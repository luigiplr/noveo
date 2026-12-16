// Pairing a phone with this Relay, by QR code or an 8-character code.
//
// The Relay's main server stays on loopback and takes only paired Noveo pages. A phone can't use
// that (it is another machine, and an https page can't call an http address), so while the
// menu's "Pair phone…" is on, a second server listens on the LAN with a deliberately small job:
//
//   GET  /            the phone's page (served by the Relay, so there is no mixed content)
//   POST /pair        trades the code for a session cookie
//   GET  /state       what a paired phone can see: a link to join the open Noveo session
//
// The Relay's signed loopback API (relay.rs) turns it on and reads the code for Noveo's Settings:
// /phone/code (starts this server, answers the code, its QR and the seconds left) and /phone/stop.
//
// The code is 8 characters of Crockford base32 (40 bits), good for one minute and one use, and
// replaced by a new one every minute. Five wrong tries lock it until the next one, so guessing
// over the network is hopeless. A phone gets an HttpOnly cookie, not a key: the LAN is plain
// HTTP, so the phone can do only what this file lets it do. It can't fetch, read files or run
// commands. Nothing here logs a code or a cookie.
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

pub const PHONE_PORT: u16 = 47838;
const CODE_TTL: Duration = Duration::from_secs(60);
const MAX_TRIES: u32 = 5;
const SESSION_TTL: Duration = Duration::from_secs(12 * 60 * 60);
/// How long the session link a Noveo tab hands over stays on offer. The tab sends a new one each minute.
const OFFER_TTL: Duration = Duration::from_secs(90);
const MAX_PHONES: usize = 16;
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

struct Inner {
    code: String,
    issued: Instant,
    tries: u32,
    sessions: HashMap<String, Instant>,
    offer: Option<(String, Instant)>,
}

pub struct PhoneState {
    inner: Mutex<Inner>,
    /// Whether the LAN server should be up (the menu turns it on; stopping the Relay turns it off).
    running: std::sync::Arc<AtomicBool>,
    enabled: AtomicBool,
    /// Whether a LAN server thread is running now.
    serving: AtomicBool,
}

fn new_code() -> String {
    let bytes = uuid::Uuid::new_v4();
    bytes
        .as_bytes()
        .iter()
        .take(8)
        .map(|b| ALPHABET[(*b & 31) as usize] as char)
        .collect()
}

/// A typed code as stored: upper case, without spaces or dashes, with the look-alikes Crockford folds together.
fn normalize(input: &str) -> String {
    input
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| match c.to_ascii_uppercase() {
            'O' => '0',
            'I' | 'L' => '1',
            c => c,
        })
        .collect()
}

fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

impl PhoneState {
    pub fn new(running: std::sync::Arc<AtomicBool>) -> Self {
        Self {
            running,
            inner: Mutex::new(Inner {
                code: new_code(),
                issued: Instant::now(),
                tries: 0,
                sessions: HashMap::new(),
                offer: None,
            }),
            enabled: AtomicBool::new(false),
            serving: AtomicBool::new(false),
        }
    }

    /// Turns pairing off: the LAN server stops and every phone is forgotten.
    pub fn disable(&self) {
        self.enabled.store(false, Ordering::SeqCst);
        if let Ok(mut inner) = self.inner.lock() {
            inner.sessions.clear();
            inner.offer = None;
        }
    }

    fn rotate(inner: &mut Inner) {
        inner.code = new_code();
        inner.issued = Instant::now();
        inner.tries = 0;
    }

    /// The code on offer and the seconds it has left, replaced first when its minute is up.
    fn current(&self) -> (String, u64) {
        let Ok(mut inner) = self.inner.lock() else {
            return (String::new(), 0);
        };
        if inner.issued.elapsed() >= CODE_TTL {
            Self::rotate(&mut inner);
        }
        (
            inner.code.clone(),
            CODE_TTL.saturating_sub(inner.issued.elapsed()).as_secs(),
        )
    }

    /// A session token for a right code (which is spent), None for a wrong one or a locked code.
    fn redeem(&self, input: &str) -> Result<String, bool> {
        let Ok(mut inner) = self.inner.lock() else {
            return Err(false);
        };
        if inner.issued.elapsed() >= CODE_TTL {
            Self::rotate(&mut inner);
        }
        if inner.tries >= MAX_TRIES {
            return Err(true);
        }
        inner.tries += 1;
        if !same(&normalize(input), &inner.code) {
            return Err(inner.tries >= MAX_TRIES);
        }
        Self::rotate(&mut inner);
        let token = format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        let now = Instant::now();
        inner
            .sessions
            .retain(|_, at| now.duration_since(*at) < SESSION_TTL);
        inner.sessions.insert(token.clone(), now);
        while inner.sessions.len() > MAX_PHONES {
            let Some(oldest) = inner
                .sessions
                .iter()
                .min_by_key(|(_, at)| **at)
                .map(|(t, _)| t.clone())
            else {
                break;
            };
            inner.sessions.remove(&oldest);
        }
        Ok(token)
    }

    fn paired(&self, token: &str) -> bool {
        self.inner.lock().ok().is_some_and(|i| {
            i.sessions
                .iter()
                .any(|(t, at)| same(t, token) && at.elapsed() < SESSION_TTL)
        })
    }

    /// The session link a paired Noveo tab hands over for phones. Only a Noveo join link is kept.
    pub fn set_offer(&self, link: &str) -> bool {
        let ok = crate::relay::ALLOWED_ORIGINS.iter().any(|o| {
            link.strip_prefix(&format!("{o}/app#join="))
                .is_some_and(|c| {
                    !c.is_empty()
                        && c.len() <= 64
                        && c.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                })
        });
        if ok {
            if let Ok(mut inner) = self.inner.lock() {
                inner.offer = Some((link.to_string(), Instant::now()));
            }
        }
        ok
    }

    fn offer(&self) -> Option<String> {
        self.inner.lock().ok().and_then(|i| {
            i.offer
                .as_ref()
                .filter(|(_, at)| at.elapsed() < OFFER_TTL)
                .map(|(l, _)| l.clone())
        })
    }

    /// What Noveo's Settings shows: the code, its QR, the seconds left and how many phones are paired.
    pub fn screen(&self) -> serde_json::Value {
        let (code, left) = self.current();
        let phones = self.inner.lock().map(|i| i.sessions.len()).unwrap_or(0);
        let qr = lan_ip().and_then(|ip| qr_svg(&format!("http://{ip}:{PHONE_PORT}/#{code}")));
        serde_json::json!({ "code": code, "left": left, "qr": qr, "phones": phones })
    }

    /// Starts the LAN server (once). Err when its port is taken.
    pub fn enable(self: &std::sync::Arc<Self>) -> Result<(), String> {
        self.enabled.store(true, Ordering::SeqCst);
        if self.serving.swap(true, Ordering::SeqCst) {
            return Ok(());
        }
        let server = match Server::http(("0.0.0.0", PHONE_PORT)) {
            Ok(s) => s,
            Err(e) => {
                self.serving.store(false, Ordering::SeqCst);
                self.enabled.store(false, Ordering::SeqCst);
                return Err(format!("Port {PHONE_PORT} is in use ({e})"));
            }
        };
        let state = self.clone();
        let relay_running = self.running.clone();
        std::thread::spawn(move || {
            while state.enabled.load(Ordering::SeqCst) && relay_running.load(Ordering::Relaxed) {
                if let Ok(Some(request)) = server.recv_timeout(Duration::from_millis(300)) {
                    state.handle(request);
                }
            }
            drop(server);
            state.serving.store(false, Ordering::SeqCst);
        });
        Ok(())
    }

    fn handle(&self, mut request: Request) {
        let host = header(&request, "host").unwrap_or_default();
        let hostname = host
            .rsplit_once(':')
            .map_or(host.as_str(), |(h, _)| h)
            .trim_matches(|c| c == '[' || c == ']')
            .to_string();
        // A name that isn't an address is a rebinding attempt: a page elsewhere pointed at this machine.
        let by_address = hostname.parse::<IpAddr>().is_ok();
        if !by_address {
            return reply(request, 403, "text/plain", "forbidden", None);
        }
        let path = request.url().split('?').next().unwrap_or("/").to_string();
        let method = request.method().clone();
        match (&method, path.as_str()) {
            (Method::Get, "/") => reply(request, 200, "text/html; charset=utf-8", PHONE_PAGE, None),
            (Method::Post, "/pair") => {
                let mut body = String::new();
                if std::io::Read::read_to_string(
                    &mut std::io::Read::take(request.as_reader(), 512),
                    &mut body,
                )
                .is_err()
                {
                    return reply(request, 400, "text/plain", "bad request", None);
                }
                let code = serde_json::from_str::<serde_json::Value>(&body)
                    .ok()
                    .and_then(|v| v["code"].as_str().map(str::to_string))
                    .unwrap_or_default();
                match self.redeem(&code) {
                    Ok(token) => {
                        let cookie = format!(
                            "noveo_phone={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={}",
                            SESSION_TTL.as_secs()
                        );
                        reply(
                            request,
                            200,
                            "application/json",
                            "{\"paired\":true}",
                            Some(cookie),
                        )
                    }
                    Err(locked) => reply(
                        request,
                        if locked { 429 } else { 403 },
                        "application/json",
                        "{\"paired\":false}",
                        None,
                    ),
                }
            }
            (Method::Get, "/state") => {
                let token = header(&request, "cookie").and_then(|c| {
                    c.split(';')
                        .find_map(|p| p.trim().strip_prefix("noveo_phone=").map(str::to_string))
                });
                if !token.is_some_and(|t| self.paired(&t)) {
                    return reply(request, 401, "application/json", "{\"paired\":false}", None);
                }
                reply(
                    request,
                    200,
                    "application/json",
                    &serde_json::json!({ "paired": true, "offer": self.offer() }).to_string(),
                    None,
                )
            }
            _ => reply(request, 404, "text/plain", "not found", None),
        }
    }
}

fn header(request: &Request, name: &str) -> Option<String> {
    request
        .headers()
        .iter()
        .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name))
        .map(|h| h.value.as_str().to_string())
}

fn reply(request: Request, status: u16, content_type: &str, body: &str, cookie: Option<String>) {
    let mut headers = vec![
        Header::from_bytes("content-type", content_type).unwrap(),
        Header::from_bytes("cache-control", "no-store").unwrap(),
        Header::from_bytes("x-content-type-options", "nosniff").unwrap(),
        Header::from_bytes("x-frame-options", "DENY").unwrap(),
        Header::from_bytes("referrer-policy", "no-referrer").unwrap(),
        Header::from_bytes("content-security-policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'").unwrap(),
    ];
    if let Some(cookie) = cookie {
        if let Ok(h) = Header::from_bytes("set-cookie", cookie) {
            headers.push(h);
        }
    }
    let _ = request.respond(Response::new(
        StatusCode(status),
        headers,
        std::io::Cursor::new(body.as_bytes().to_vec()),
        Some(body.len()),
        None,
    ));
}

/// This computer's address on the network a phone would join: the one a route to the internet leaves from.
/// Connecting a UDP socket sends nothing; it only picks the interface.
pub fn lan_ip() -> Option<IpAddr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect(SocketAddr::from(([192, 0, 2, 1], 9))).ok()?;
    socket
        .local_addr()
        .ok()
        .map(|a| a.ip())
        .filter(|ip| !ip.is_loopback() && !ip.is_unspecified())
}

fn qr_svg(text: &str) -> Option<String> {
    let code = qrcode::QrCode::new(text.as_bytes()).ok()?;
    Some(
        code.render::<qrcode::render::svg::Color>()
            .min_dimensions(220, 220)
            .quiet_zone(true)
            .dark_color(qrcode::render::svg::Color("#000"))
            .light_color(qrcode::render::svg::Color("#fff"))
            .build(),
    )
}

const PHONE_PAGE: &str = concat!(
    "<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width,initial-scale=1\"><title>Noveo Relay</title>",
    "<style>:root{color-scheme:light dark;--a:#2563eb;font:16px/1.4 system-ui,sans-serif}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;box-sizing:border-box}main{width:100%;max-width:360px;display:grid;gap:16px;justify-items:center;text-align:center}h1{font-size:20px;margin:0}p{margin:0;opacity:.7}input{width:100%;box-sizing:border-box;font:600 24px ui-monospace,monospace;letter-spacing:.16em;text-align:center;text-transform:uppercase;padding:14px;border-radius:12px;border:1px solid #8886;background:transparent;color:inherit}.b,button{width:100%;box-sizing:border-box;font:inherit;font-weight:600;padding:14px;border-radius:12px;border:0;background:var(--a);color:#fff;text-decoration:none;cursor:pointer}.err{color:#dc2626;opacity:1}</style>",
    "<main id=m></main><script>",
    r#"
const m=document.getElementById('m');
const el=(t,p,...k)=>{const e=document.createElement(t);Object.assign(e,p);e.append(...k);return e};
const show=(...k)=>m.replaceChildren(...k);
let timer;
function form(code,msg){
  clearInterval(timer);
  const i=el('input',{placeholder:'CODE',maxLength:12,autocomplete:'off',autocapitalize:'characters',spellcheck:false,inputMode:'text',value:code||''});
  const e=el('p',{className:'err'},msg||'');
  const go=async()=>{
    const r=await fetch('/pair',{method:'POST',body:JSON.stringify({code:i.value})}).catch(()=>null);
    if(r&&r.ok)return paired();
    form('',r&&r.status===429?'Too many tries. Wait for the next code.':'That code didn’t work. It changes every minute.');
  };
  i.onkeydown=ev=>{if(ev.key==='Enter')go()};
  show(el('h1',{},'Pair with Noveo Relay'),el('p',{},'Enter the code on your computer.'),i,e,el('button',{onclick:go},'Pair'));
  if(code)go();
}
async function paired(){
  const render=async()=>{
    const r=await fetch('/state').catch(()=>null);
    if(!r||r.status===401)return form('');
    const s=await r.json();
    const l=typeof s.offer==='string'&&s.offer.startsWith('https://')?s.offer:null;
    show(el('h1',{},'Paired'),
      el('p',{},l?'A session is open on your computer.':'Open a project on your computer and choose Share, then Add phone.'),
      l?el('a',{className:'b',href:l},'Join the session'):el('a',{className:'b',href:'https://noveo.dev/app'},'Open Noveo'));
  };
  await render();
  clearInterval(timer);
  timer=setInterval(render,4000);
}
const hash=location.hash.slice(1);
history.replaceState(null,'',location.pathname);
fetch('/state').then(r=>r.ok?paired():form(hash),()=>form(hash));
"#,
    "</script>"
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_are_eight_crockford_characters() {
        for _ in 0..50 {
            let c = new_code();
            assert_eq!(c.len(), 8);
            assert!(c.bytes().all(|b| ALPHABET.contains(&b)), "{c}");
        }
    }

    #[test]
    fn a_typed_code_is_forgiven_its_spacing_and_look_alikes() {
        assert_eq!(normalize("abcd 2o1l"), "ABCD2011");
        assert_eq!(normalize("ABCD-2345"), "ABCD2345");
    }

    #[test]
    fn a_code_works_once_and_locks_after_five_wrong_tries() {
        let p = PhoneState::new(std::sync::Arc::new(AtomicBool::new(true)));
        let code = p.current().0;
        assert!(p.redeem("00000000").is_err());
        let token = p.redeem(&code).expect("right code");
        assert!(p.paired(&token));
        assert!(!p.paired("nope"));
        assert!(p.redeem(&code).is_err(), "spent");
        let fresh = p.current().0;
        for _ in 0..MAX_TRIES {
            let _ = p.redeem("00000000");
        }
        assert_eq!(p.redeem(&fresh), Err(true), "locked until the next code");
    }

    #[test]
    fn only_a_noveo_join_link_is_offered() {
        let p = PhoneState::new(std::sync::Arc::new(AtomicBool::new(true)));
        assert!(p.set_offer("https://noveo.dev/app#join=ABCD2345"));
        assert_eq!(
            p.offer().as_deref(),
            Some("https://noveo.dev/app#join=ABCD2345")
        );
        assert!(!p.set_offer("https://evil.example/app#join=ABCD2345"));
        assert!(!p.set_offer("https://noveo.dev/app#join=a<b"));
    }
}
