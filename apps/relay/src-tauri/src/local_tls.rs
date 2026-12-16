// Local HTTPS for browsers that won't call http://127.0.0.1 from an https page. Safari treats
// that as mixed content and blocks it before it leaves the browser; Chrome and Firefox allow it.
// So the Relay can also answer https://127.0.0.1:47834 (the HTTP relay) and wss://127.0.0.1:47835
// (Wisp). Each TLS port only decrypts and passes the bytes to the plain server on this machine,
// which makes every check it already makes: Host, Origin, signature.
//
// The certificate is this Mac's own, made the first time the Relay starts on a Mac (or when the
// visitor chooses "Set up Safari" in the menu):
//   - a root that may only vouch for localhost, 127.0.0.1 and ::1 (X.509 name constraints),
//   - a server certificate for those names, signed by it,
//   - then the root's private key is dropped. It is never written down, so nothing can sign
//     another certificate with this root, even for those names.
// The root goes into the login keychain, trusted for SSL only; macOS asks for the visitor's
// password first. The server's key stays in the Relay's config folder, readable by this user only.
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use rcgen::{
    BasicConstraints, CertificateParams, CidrSubnet, DistinguishedName, DnType,
    ExtendedKeyUsagePurpose, GeneralSubtree, IsCa, Issuer, KeyPair, KeyUsagePurpose,
    NameConstraints, SanType,
};
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer};
use time::{Duration, OffsetDateTime};

/// The HTTP relay over TLS, in front of `relay::PORT`.
pub const RELAY_TLS_PORT: u16 = 47834;
/// Wisp over TLS, in front of `wisp::WISP_PORT`.
pub const WISP_TLS_PORT: u16 = 47835;

/// Apple's limit for a TLS server certificate from a root the user trusted is 825 days.
const VALID_DAYS: i64 = 820;
const LOOPBACK_V6: [u8; 16] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];

struct Files {
    cert: PathBuf,
    key: PathBuf,
    root: PathBuf,
    declined: PathBuf,
}

fn files() -> Result<Files, String> {
    let dir = dirs::config_dir()
        .ok_or("No application config directory")?
        .join("v0id");
    Ok(Files {
        cert: dir.join("localhost.der"),
        key: dir.join("localhost-key.der"),
        root: dir.join("localhost-root.der"),
        declined: dir.join("localhost-declined"),
    })
}

/// Whether this Mac has its certificate.
pub fn is_set_up() -> bool {
    files().is_ok_and(|f| f.cert.exists() && f.key.exists())
}

/// Whether the visitor turned down the password prompt the Relay showed on its own. It doesn't
/// ask again at every launch then; "Set up Safari" in the menu still does.
pub fn declined() -> bool {
    files().is_ok_and(|f| f.declined.exists())
}

pub fn set_declined(declined: bool) {
    let Ok(f) = files() else { return };
    if declined {
        if let Some(dir) = f.declined.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(&f.declined, b"");
    } else {
        let _ = std::fs::remove_file(&f.declined);
    }
}

struct Made {
    root: Vec<u8>,
    cert: Vec<u8>,
    key: Vec<u8>,
}

fn make() -> Result<Made, String> {
    let now = OffsetDateTime::now_utc();
    let (not_before, not_after) = (now - Duration::days(1), now + Duration::days(VALID_DAYS));

    let mut root = CertificateParams::default();
    root.distinguished_name = DistinguishedName::new();
    root.distinguished_name.push(
        DnType::CommonName,
        "Noveo Relay on this Mac (localhost only)",
    );
    root.is_ca = IsCa::Ca(BasicConstraints::Constrained(0));
    root.key_usages = vec![KeyUsagePurpose::KeyCertSign, KeyUsagePurpose::CrlSign];
    root.name_constraints = Some(NameConstraints {
        permitted_subtrees: vec![
            GeneralSubtree::DnsName("localhost".into()),
            GeneralSubtree::IpAddress(CidrSubnet::V4([127, 0, 0, 1], [255; 4])),
            GeneralSubtree::IpAddress(CidrSubnet::V6(LOOPBACK_V6, [255; 16])),
        ],
        excluded_subtrees: vec![],
    });
    root.not_before = not_before;
    root.not_after = not_after;
    let root_key = KeyPair::generate().map_err(|e| e.to_string())?;
    let root_cert = root.self_signed(&root_key).map_err(|e| e.to_string())?;

    let mut leaf =
        CertificateParams::new(vec!["localhost".to_string()]).map_err(|e| e.to_string())?;
    leaf.subject_alt_names
        .push(SanType::IpAddress([127, 0, 0, 1].into()));
    leaf.subject_alt_names
        .push(SanType::IpAddress(LOOPBACK_V6.into()));
    leaf.distinguished_name = DistinguishedName::new();
    leaf.distinguished_name
        .push(DnType::CommonName, "localhost");
    leaf.key_usages = vec![KeyUsagePurpose::DigitalSignature];
    leaf.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];
    leaf.not_before = not_before;
    leaf.not_after = not_after;
    let leaf_key = KeyPair::generate().map_err(|e| e.to_string())?;
    let leaf_cert = leaf
        .signed_by(&leaf_key, &Issuer::from_params(&root, &root_key))
        .map_err(|e| e.to_string())?;

    // root_key goes out of scope here and is never serialized.
    Ok(Made {
        root: root_cert.der().to_vec(),
        cert: leaf_cert.der().to_vec(),
        key: leaf_key.serialize_der(),
    })
}

/// Makes this Mac's certificate and asks macOS to trust its root (a password prompt). Blocks
/// until the visitor answers; call it off the main thread.
#[cfg(target_os = "macos")]
pub fn set_up() -> Result<(), String> {
    use std::process::Command;
    let f = files()?;
    let made = make()?;
    let dir = f.cert.parent().ok_or("No config directory")?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // A new root for the keychain, beside the old one until it is trusted.
    let pending = dir.join("localhost-root.pending.der");
    std::fs::write(&pending, &made.root).map_err(|e| e.to_string())?;
    let keychain = dirs::home_dir()
        .ok_or("No home directory")?
        .join("Library/Keychains/login.keychain-db");
    let trusted = Command::new("/usr/bin/security")
        .args(["add-trusted-cert", "-r", "trustRoot", "-p", "ssl", "-k"])
        .arg(&keychain)
        .arg(&pending)
        .status()
        .map_err(|e| e.to_string())?;
    if !trusted.success() {
        let _ = std::fs::remove_file(&pending);
        return Err("macOS didn't trust the certificate".into());
    }
    // The previous root, if any, leaves the keychain: it vouches for nothing the Relay still serves.
    if let Ok(old) = std::fs::read(&f.root) {
        let _ = Command::new("/usr/bin/security")
            .args(["delete-certificate", "-t", "-Z", &sha256_hex(&old)])
            .arg(&keychain)
            .status();
    }
    std::fs::rename(&pending, &f.root).map_err(|e| e.to_string())?;
    write_private(&f.key, &made.key)?;
    std::fs::write(&f.cert, &made.cert).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(not(target_os = "macos"))]
pub fn set_up() -> Result<(), String> {
    Err("Only Safari on a Mac needs this".into())
}

fn write_private(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path).map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())
}

/// A certificate's SHA-256, as `security delete-certificate -Z` takes it.
#[cfg(target_os = "macos")]
fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect()
}

/// ring, as reqwest already uses. Its provider is deprecated for lacking post-quantum key
/// exchange, which guards traffic on a network; this never leaves the machine.
#[allow(deprecated)]
fn provider() -> Arc<rustls::crypto::CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

fn server_config() -> Result<Arc<rustls::ServerConfig>, String> {
    let f = files()?;
    let cert = CertificateDer::from(std::fs::read(&f.cert).map_err(|e| e.to_string())?);
    let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(
        std::fs::read(&f.key).map_err(|e| e.to_string())?,
    ));
    let mut config = rustls::ServerConfig::builder_with_provider(provider())
        .with_safe_default_protocol_versions()
        .map_err(|e| e.to_string())?
        .with_no_client_auth()
        .with_single_cert(vec![cert], key)
        .map_err(|e| e.to_string())?;
    // Both servers behind it speak HTTP/1.1 (tiny_http, and the WebSocket upgrade).
    config.alpn_protocols = vec![b"http/1.1".to_vec()];
    Ok(Arc::new(config))
}

/// The certificate the TLS ports serve; `reload` swaps in a new one for the next connection.
static CONFIG: std::sync::RwLock<Option<Arc<rustls::ServerConfig>>> = std::sync::RwLock::new(None);

/// Loads the certificate on disk for new connections (after `set_up` made a new one).
pub fn reload() -> Result<(), String> {
    let config = server_config()?;
    *CONFIG.write().map_err(|e| e.to_string())? = Some(config);
    Ok(())
}

/// Starts both TLS ports, once this Mac has its certificate. Each connection is decrypted and
/// passed to the plain server on 127.0.0.1; `running` pauses them with the Relay.
pub fn spawn(running: Arc<AtomicBool>) -> Result<(), String> {
    reload()?;
    let relay =
        std::net::TcpListener::bind(("127.0.0.1", RELAY_TLS_PORT)).map_err(|e| e.to_string())?;
    let wisp =
        std::net::TcpListener::bind(("127.0.0.1", WISP_TLS_PORT)).map_err(|e| e.to_string())?;
    for listener in [&relay, &wisp] {
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    }
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?;
    std::thread::Builder::new()
        .name("local-tls".into())
        .spawn(move || {
            runtime.block_on(async move {
                tokio::spawn(front(relay, crate::relay::PORT, running.clone()));
                front(wisp, crate::wisp::WISP_PORT, running).await;
            });
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

async fn front(listener: std::net::TcpListener, backend: u16, running: Arc<AtomicBool>) {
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
        let Some(config) = CONFIG.read().ok().and_then(|c| c.clone()) else {
            continue;
        };
        let acceptor = tokio_rustls::TlsAcceptor::from(config);
        tokio::spawn(async move {
            let Ok(Ok(mut tls)) =
                tokio::time::timeout(std::time::Duration::from_secs(10), acceptor.accept(socket))
                    .await
            else {
                return;
            };
            let Ok(mut plain) = tokio::net::TcpStream::connect(("127.0.0.1", backend)).await else {
                return;
            };
            let _ = tokio::io::copy_bidirectional(&mut tls, &mut plain).await;
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn makes_a_localhost_only_chain_that_rustls_serves() {
        let made = make().unwrap();
        assert!(!made.root.is_empty() && !made.cert.is_empty());
        let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(made.key));
        let config = rustls::ServerConfig::builder_with_provider(provider())
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(vec![CertificateDer::from(made.cert.clone())], key);
        assert!(config.is_ok());
    }

    #[test]
    fn a_client_trusting_only_the_root_accepts_loopback() {
        use rustls::client::danger::ServerCertVerifier;
        use rustls::pki_types::{ServerName, UnixTime};
        let made = make().unwrap();
        let mut roots = rustls::RootCertStore::empty();
        roots.add(CertificateDer::from(made.root.clone())).unwrap();
        let provider = provider();
        let verifier =
            rustls::client::WebPkiServerVerifier::builder_with_provider(Arc::new(roots), provider)
                .build()
                .unwrap();
        let leaf = CertificateDer::from(made.cert);
        for name in ["127.0.0.1", "localhost", "::1"] {
            let server = ServerName::try_from(name).unwrap();
            assert!(
                verifier
                    .verify_server_cert(&leaf, &[], &server, &[], UnixTime::now())
                    .is_ok(),
                "{name}"
            );
        }
        let other = ServerName::try_from("example.com").unwrap();
        assert!(
            verifier
                .verify_server_cert(&leaf, &[], &other, &[], UnixTime::now())
                .is_err()
        );
    }

    #[test]
    fn the_front_passes_bytes_both_ways_over_tls() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let made = make().unwrap();
        let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(made.key.clone()));
        let config = rustls::ServerConfig::builder_with_provider(provider())
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(vec![CertificateDer::from(made.cert.clone())], key)
            .unwrap();
        *CONFIG.write().unwrap() = Some(Arc::new(config));

        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        runtime.block_on(async {
            // A backend that answers each line with "ok: " and the line.
            let backend = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let backend_port = backend.local_addr().unwrap().port();
            tokio::spawn(async move {
                let (mut s, _) = backend.accept().await.unwrap();
                let mut buf = [0u8; 64];
                let n = s.read(&mut buf).await.unwrap();
                s.write_all(&[b"ok: ", &buf[..n]].concat()).await.unwrap();
            });
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.set_nonblocking(true).unwrap();
            let port = listener.local_addr().unwrap().port();
            tokio::spawn(front(
                listener,
                backend_port,
                Arc::new(AtomicBool::new(true)),
            ));

            let mut roots = rustls::RootCertStore::empty();
            roots.add(CertificateDer::from(made.root)).unwrap();
            let client = rustls::ClientConfig::builder_with_provider(provider())
                .with_safe_default_protocol_versions()
                .unwrap()
                .with_root_certificates(roots)
                .with_no_client_auth();
            let tcp = tokio::net::TcpStream::connect(("127.0.0.1", port))
                .await
                .unwrap();
            let name = rustls::pki_types::ServerName::try_from("127.0.0.1").unwrap();
            let mut tls = tokio_rustls::TlsConnector::from(Arc::new(client))
                .connect(name, tcp)
                .await
                .unwrap();
            tls.write_all(b"hello").await.unwrap();
            let mut out = Vec::new();
            tls.read_to_end(&mut out).await.ok();
            assert_eq!(out, b"ok: hello");
        });
    }
}
