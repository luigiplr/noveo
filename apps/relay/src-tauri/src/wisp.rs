// Noveo Relay's Wisp server: real TCP sockets for Linux in the tab. Wisp (v1,
// github.com/MercuryWorkshop/wisp-protocol) carries many TCP streams over one WebSocket; the
// page gives this server to unkernel as its network (src/guestWisp.ts), so the guest's
// connections leave from this machine with TLS end to end.
//
// Hand-written on tokio and tokio-tungstenite: the one Wisp server crate, wisp-mux, is
// LGPL-3.0 (awkward in this MIT app, linked statically) and has had no release since 2024.
// The protocol is four packet types; flow control is one credit window per stream.
//
// The same rules as the HTTP relay: loopback only, Noveo's origins and local pages only, a fresh signature by a
// paired page required (src/pairing.rs; in the query, since a browser WebSocket can't send headers), and nothing logged about
// the streams. Like the HTTP relay it reaches private addresses (the visitor's own network
// and this machine), by the user's choice: Linux in the tab may talk to local services.
use futures_util::{SinkExt, StreamExt, future};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc;
use tokio::task::AbortHandle;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::http::StatusCode;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;

pub const WISP_PORT: u16 = 47833;
/// Packets a client may send on a stream before it waits for a CONTINUE.
const BUFFER: u32 = 128;
const MAX_STREAMS: usize = 512;
const MAX_PACKET: usize = 1 << 20;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

const CONNECT: u8 = 0x01;
const DATA: u8 = 0x02;
const CONTINUE: u8 = 0x03;
const CLOSE: u8 = 0x04;
const TCP: u8 = 0x01;
const CLOSE_VOLUNTARY: u8 = 0x02;
const CLOSE_NETWORK: u8 = 0x03;
const CLOSE_INVALID: u8 = 0x41;
const CLOSE_UNREACHABLE: u8 = 0x42;
const CLOSE_TIMEOUT: u8 = 0x43;
const CLOSE_REFUSED: u8 = 0x44;
const CLOSE_BLOCKED: u8 = 0x48;
const CLOSE_THROTTLED: u8 = 0x49;

type Streams = Arc<Mutex<HashMap<u32, (mpsc::Sender<Vec<u8>>, AbortHandle)>>>;

/// Binds the server once; it answers only while `running` (the tray's Start and Stop).
pub fn spawn(
    pairing: Arc<crate::pairing::Pairing>,
    allowed_origins: fn(&str) -> bool,
    running: Arc<AtomicBool>,
) -> Result<(), String> {
    let listener =
        std::net::TcpListener::bind(("127.0.0.1", WISP_PORT)).map_err(|e| e.to_string())?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?;
    std::thread::Builder::new()
        .name("wisp".into())
        .spawn(move || {
            runtime.block_on(async move {
                let Ok(listener) = tokio::net::TcpListener::from_std(listener) else {
                    return;
                };
                loop {
                    let Ok((socket, _)) = listener.accept().await else {
                        continue;
                    };
                    if !running.load(Ordering::Relaxed) {
                        continue;
                    }
                    let (pairing, running) = (pairing.clone(), running.clone());
                    tokio::spawn(
                        async move { serve(socket, pairing, allowed_origins, running).await },
                    );
                }
            });
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Whether a WebSocket handshake may open: this machine's address as Host, a Noveo origin, and
/// `auth` in the query: a signature of "GET" and the path, used once and only within a minute.
fn allowed(
    request: &Request,
    pairing: &crate::pairing::Pairing,
    allowed_origins: fn(&str) -> bool,
) -> bool {
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok());
    // The plain port, or the TLS one in front of it (local_tls.rs).
    let host_ok = header("host").is_some_and(|h| {
        [WISP_PORT, crate::local_tls::WISP_TLS_PORT]
            .iter()
            .any(|p| h == format!("127.0.0.1:{p}") || h == format!("localhost:{p}"))
    });
    let origin_ok = header("origin").is_some_and(|o| allowed_origins(o));
    host_ok
        && origin_ok
        && query_auth(request.uri().query().unwrap_or(""))
            .is_some_and(|a| pairing.verify("GET", request.uri().path(), a, b""))
}

fn query_auth(query: &str) -> Option<&str> {
    query.split('&').find_map(|pair| pair.strip_prefix("auth="))
}

fn packet(kind: u8, id: u32, payload: &[u8]) -> Vec<u8> {
    let mut p = Vec::with_capacity(5 + payload.len());
    p.push(kind);
    p.extend_from_slice(&id.to_le_bytes());
    p.extend_from_slice(payload);
    p
}

/// A CONNECT's payload: TCP only, a port and a host name (or address).
fn parse_connect(payload: &[u8]) -> Result<(String, u16), u8> {
    if payload.len() < 4 {
        return Err(CLOSE_INVALID);
    }
    if payload[0] != TCP {
        return Err(CLOSE_BLOCKED);
    }
    let port = u16::from_le_bytes([payload[1], payload[2]]);
    let host = std::str::from_utf8(&payload[3..])
        .map_err(|_| CLOSE_INVALID)?
        .trim_matches(|c| c == '[' || c == ']');
    if port == 0
        || host.is_empty()
        || host.len() > 253
        || host.contains(|c: char| c.is_whitespace() || c == '/')
    {
        return Err(CLOSE_INVALID);
    }
    Ok((host.to_string(), port))
}

async fn serve(
    socket: TcpStream,
    pairing: Arc<crate::pairing::Pairing>,
    allowed_origins: fn(&str) -> bool,
    running: Arc<AtomicBool>,
) {
    let _ = socket.set_nodelay(true);
    let check = |request: &Request, response: Response| -> Result<Response, ErrorResponse> {
        if allowed(request, &pairing, allowed_origins) {
            return Ok(response);
        }
        let mut refused = ErrorResponse::new(Some("forbidden".into()));
        *refused.status_mut() = StatusCode::FORBIDDEN;
        Err(refused)
    };
    let config = WebSocketConfig::default()
        .max_message_size(Some(MAX_PACKET + 5))
        .max_frame_size(Some(MAX_PACKET + 5));
    let Ok(ws) = tokio_tungstenite::accept_hdr_async_with_config(socket, check, Some(config)).await
    else {
        return;
    };
    let (mut sink, mut source) = ws.split();
    let (tx, mut rx) = mpsc::channel::<Vec<u8>>(1024);
    let writer = tokio::spawn(async move {
        while let Some(p) = rx.recv().await {
            if sink.send(Message::binary(p)).await.is_err() {
                break;
            }
        }
        let _ = sink.close().await;
    });
    // The handshake: the window every stream starts with.
    if tx
        .send(packet(CONTINUE, 0, &BUFFER.to_le_bytes()))
        .await
        .is_err()
    {
        return;
    }
    let streams: Streams = Arc::default();
    loop {
        if !running.load(Ordering::Relaxed) {
            break;
        }
        let message = match tokio::time::timeout(Duration::from_secs(1), source.next()).await {
            Err(_) => continue,
            Ok(Some(Ok(m))) => m,
            Ok(_) => break,
        };
        let data = match message {
            Message::Binary(b) => b,
            Message::Close(_) => break,
            _ => continue,
        };
        if data.len() < 5 {
            continue;
        }
        let id = u32::from_le_bytes([data[1], data[2], data[3], data[4]]);
        let payload = &data[5..];
        match data[0] {
            CONNECT => {
                let refused = {
                    let mut map = streams.lock().unwrap();
                    match parse_connect(payload) {
                        Err(reason) => Some(reason),
                        Ok(_) if map.len() >= MAX_STREAMS => Some(CLOSE_THROTTLED),
                        Ok(_) if id == 0 || map.contains_key(&id) => Some(CLOSE_INVALID),
                        Ok((host, port)) => {
                            // Twice the window: a client never has more than one window of packets in flight.
                            let (to_target, from_client) =
                                mpsc::channel::<Vec<u8>>(2 * BUFFER as usize);
                            let task = tokio::spawn(stream(
                                id,
                                host,
                                port,
                                from_client,
                                to_target.clone(),
                                tx.clone(),
                                streams.clone(),
                            ));
                            map.insert(id, (to_target, task.abort_handle()));
                            None
                        }
                    }
                };
                if let Some(reason) = refused {
                    let _ = tx.send(packet(CLOSE, id, &[reason])).await;
                }
            }
            DATA => {
                let sender = streams.lock().unwrap().get(&id).map(|(s, _)| s.clone());
                if let Some(sender) = sender {
                    if sender.try_send(payload.to_vec()).is_err() {
                        let gone = streams.lock().unwrap().remove(&id);
                        if let Some((_, task)) = gone {
                            task.abort();
                        }
                        let _ = tx.send(packet(CLOSE, id, &[CLOSE_THROTTLED])).await;
                    }
                }
            }
            // Dropping its sender ends the stream's task, which closes the socket.
            CLOSE => {
                streams.lock().unwrap().remove(&id);
            }
            _ => {}
        }
    }
    let left: Vec<_> = streams.lock().unwrap().drain().collect();
    for (_, (_, task)) in left {
        task.abort();
    }
    drop(tx);
    let _ = writer.await;
}

/// One stream: connects, then copies both ways until either side ends.
async fn stream(
    id: u32,
    host: String,
    port: u16,
    mut from_client: mpsc::Receiver<Vec<u8>>,
    mine: mpsc::Sender<Vec<u8>>,
    tx: mpsc::Sender<Vec<u8>>,
    streams: Streams,
) {
    let reason = match tokio::time::timeout(
        CONNECT_TIMEOUT,
        TcpStream::connect((host.as_str(), port)),
    )
    .await
    {
        Err(_) => Some(CLOSE_TIMEOUT),
        Ok(Err(e)) if e.kind() == std::io::ErrorKind::ConnectionRefused => Some(CLOSE_REFUSED),
        Ok(Err(_)) => Some(CLOSE_UNREACHABLE),
        Ok(Ok(socket)) => {
            let _ = socket.set_nodelay(true);
            let (mut rd, mut wr) = socket.into_split();
            let up = async {
                // A new window once the client has spent the last one, and so has nothing in flight.
                let mut spent = 0u32;
                while let Some(data) = from_client.recv().await {
                    if wr.write_all(&data).await.is_err() {
                        return Some(CLOSE_NETWORK);
                    }
                    spent += 1;
                    if spent == BUFFER {
                        spent = 0;
                        if tx
                            .send(packet(CONTINUE, id, &BUFFER.to_le_bytes()))
                            .await
                            .is_err()
                        {
                            return None;
                        }
                    }
                }
                let _ = wr.shutdown().await;
                None // the client closed the stream
            };
            let down = async {
                let mut buf = vec![0u8; 64 * 1024];
                loop {
                    match rd.read(&mut buf).await {
                        Ok(0) => return Some(CLOSE_VOLUNTARY),
                        Err(_) => return Some(CLOSE_NETWORK),
                        Ok(n) => {
                            if tx.send(packet(DATA, id, &buf[..n])).await.is_err() {
                                return None;
                            }
                        }
                    }
                }
            };
            match future::select(Box::pin(up), Box::pin(down)).await {
                future::Either::Left((r, _)) | future::Either::Right((r, _)) => r,
            }
        }
    };
    {
        let mut map = streams.lock().unwrap();
        if map.get(&id).is_some_and(|(s, _)| s.same_channel(&mine)) {
            map.remove(&id);
        }
    }
    if let Some(reason) = reason {
        let _ = tx.send(packet(CLOSE, id, &[reason])).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_tcp_connect() {
        let mut p = vec![TCP];
        p.extend_from_slice(&443u16.to_le_bytes());
        p.extend_from_slice(b"registry.npmjs.org");
        assert_eq!(
            parse_connect(&p),
            Ok(("registry.npmjs.org".to_string(), 443))
        );
        // Private addresses are allowed: the guest may reach the visitor's own network.
        let mut lan = vec![TCP];
        lan.extend_from_slice(&80u16.to_le_bytes());
        lan.extend_from_slice(b"192.168.1.10");
        assert!(parse_connect(&lan).is_ok());
    }

    #[test]
    fn refuses_udp_and_nonsense() {
        assert_eq!(parse_connect(&[0x02, 53, 0, b'a']), Err(CLOSE_BLOCKED));
        assert_eq!(parse_connect(&[TCP, 0, 0, b'a']), Err(CLOSE_INVALID));
        assert_eq!(parse_connect(&[TCP, 80, 0]), Err(CLOSE_INVALID));
        assert_eq!(
            parse_connect(&[TCP, 80, 0, b'a', b' ', b'b']),
            Err(CLOSE_INVALID)
        );
    }

    #[test]
    fn packets_are_little_endian() {
        assert_eq!(
            packet(CONTINUE, 0, &BUFFER.to_le_bytes()),
            vec![3, 0, 0, 0, 0, 128, 0, 0, 0]
        );
        assert_eq!(
            packet(CLOSE, 0x0102_0304, &[CLOSE_VOLUNTARY]),
            vec![4, 4, 3, 2, 1, 2]
        );
    }

    #[test]
    fn handshakes_need_host_origin_and_a_fresh_signature() {
        use crate::pairing::testing::{pairing, signed_now};
        let p = pairing();
        let origins: fn(&str) -> bool = |o| o == "https://noveo.dev";
        let req = |host: &str, origin: Option<&str>, query: &str| {
            let mut b = Request::builder()
                .uri(format!("/?{query}"))
                .header("host", host);
            if let Some(o) = origin {
                b = b.header("origin", o);
            }
            b.body(()).unwrap()
        };
        let host = format!("127.0.0.1:{WISP_PORT}");
        let auth = format!("auth={}", signed_now(&p, "GET", "/"));
        assert!(!allowed(
            &req(&host, Some("https://evil.dev"), &auth),
            &p,
            origins
        ));
        assert!(!allowed(&req(&host, None, &auth), &p, origins));
        assert!(!allowed(
            &req("evil.dev", Some("https://noveo.dev"), &auth),
            &p,
            origins
        ));
        assert!(allowed(
            &req(&host, Some("https://noveo.dev"), &auth),
            &p,
            origins
        ));
        assert!(
            !allowed(&req(&host, Some("https://noveo.dev"), &auth), &p, origins),
            "replayed"
        );
        assert!(!allowed(
            &req(&host, Some("https://noveo.dev"), ""),
            &p,
            origins
        ));
        assert!(!allowed(
            &req(
                &host,
                Some("https://noveo.dev"),
                &format!("auth={}", signed_now(&p, "GET", "/other"))
            ),
            &p,
            origins
        ));
    }
}
