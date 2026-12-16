// Who may use this Relay: Noveo pages that hold a key from /pair (or the token from the menu).
//
// A paired page never sends its key. Each request carries one header (or, for the Wisp
// WebSocket, which can't send headers, one query value):
//
//   x-noveo-relay: <id>.<ms timestamp>.<nonce>.<hex HMAC-SHA256>
//
// signed over "<METHOD>\n<path and query>\n<timestamp>\n<nonce>\n<hex SHA-256 of the body>".
// A signature older than a minute, or with a nonce already seen, is refused, so a captured
// request can't be replayed. The page keeps its key non-extractable (WebCrypto, src/relay.ts).
//
// "main" is the token the menu copies, for pairing by hand; /pair hands out a key per browser.
use hmac::{Hmac, KeyInit, Mac};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub const AUTH_HEADER: &str = "x-noveo-relay";
const MAIN: &str = "main";
const SKEW_MS: u64 = 60_000;
const MAX_CLIENTS: usize = 16;

struct Inner {
    master: String,
    /// Oldest first; a 17th pairing drops the oldest.
    clients: Vec<(String, String)>,
    /// Nonces seen in the last two minutes, with their timestamps.
    seen: HashMap<String, u64>,
}

pub struct Pairing {
    inner: Mutex<Inner>,
    path: PathBuf,
}

fn random_hex() -> String {
    format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    )
}
fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
fn is_hex(s: &str, len: std::ops::RangeInclusive<usize>) -> bool {
    len.contains(&s.len()) && s.bytes().all(|b| b.is_ascii_hexdigit())
}
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
fn unhex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 {
        return None;
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok())
        .collect()
}

/// The text a request's signature covers.
pub fn message(method: &str, path: &str, ts: &str, nonce: &str, body: &[u8]) -> String {
    format!(
        "{method}\n{path}\n{ts}\n{nonce}\n{}",
        hex(&Sha256::digest(body))
    )
}

impl Pairing {
    /// Reads relay.json (the folder keeps its first name, so an updated Relay stays paired).
    pub fn load() -> Result<Self, String> {
        let dir = dirs::config_dir()
            .ok_or("No application config directory")?
            .join("v0id");
        Self::load_from(dir.join("relay.json"))
    }

    fn load_from(path: PathBuf) -> Result<Self, String> {
        let saved: serde_json::Value = std::fs::read_to_string(&path)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        let master = saved["token"]
            .as_str()
            .filter(|t| is_hex(t, 64..=64))
            .map(str::to_string);
        let clients = saved["clients"]
            .as_array()
            .map(|list| {
                list.iter()
                    .filter_map(|c| {
                        let (id, key) = (c["id"].as_str()?, c["key"].as_str()?);
                        (is_hex(id, 16..=32) && is_hex(key, 64..=64))
                            .then(|| (id.to_string(), key.to_string()))
                    })
                    .collect()
            })
            .unwrap_or_default();
        let fresh = master.is_none();
        let pairing = Self {
            inner: Mutex::new(Inner {
                master: master.unwrap_or_else(random_hex),
                clients,
                seen: HashMap::new(),
            }),
            path,
        };
        if fresh {
            pairing.save()?;
        }
        Ok(pairing)
    }

    fn save(&self) -> Result<(), String> {
        let inner = self.inner.lock().map_err(|_| "pairing lock poisoned")?;
        let clients: Vec<_> = inner
            .clients
            .iter()
            .map(|(id, key)| serde_json::json!({ "id": id, "key": key }))
            .collect();
        let text = serde_json::json!({ "token": inner.master, "clients": clients }).to_string();
        drop(inner);
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(&self.path, text).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&self.path, std::fs::Permissions::from_mode(0o600))
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    /// The token the menu copies.
    pub fn master(&self) -> String {
        self.inner
            .lock()
            .map(|i| i.master.clone())
            .unwrap_or_default()
    }

    /// A new browser's id and key.
    pub fn pair(&self) -> Result<(String, String), String> {
        let (id, key) = (uuid::Uuid::new_v4().simple().to_string(), random_hex());
        {
            let mut inner = self.inner.lock().map_err(|_| "pairing lock poisoned")?;
            inner.clients.push((id.clone(), key.clone()));
            let extra = inner.clients.len().saturating_sub(MAX_CLIENTS);
            inner.clients.drain(..extra);
        }
        self.save()?;
        Ok((id, key))
    }

    /// Whether `auth` is a fresh, unreplayed signature of this request by a paired browser.
    pub fn verify(&self, method: &str, path: &str, auth: &str, body: &[u8]) -> bool {
        self.verify_at(method, path, auth, body, now_ms())
    }

    /// The verified pairing id: native workspace grants belong to this browser, not to the Relay
    /// globally. Verification consumes the nonce, so a request calls this once, not this + verify.
    pub fn verify_client(
        &self,
        method: &str,
        path: &str,
        auth: &str,
        body: &[u8],
    ) -> Option<String> {
        let id = auth.split('.').next()?.to_string();
        self.verify(method, path, auth, body).then_some(id)
    }

    fn verify_at(&self, method: &str, path: &str, auth: &str, body: &[u8], now: u64) -> bool {
        let mut parts = auth.split('.');
        let (Some(id), Some(ts), Some(nonce), Some(sig), None) = (
            parts.next(),
            parts.next(),
            parts.next(),
            parts.next(),
            parts.next(),
        ) else {
            return false;
        };
        let Ok(at) = ts.parse::<u64>() else {
            return false;
        };
        if at.abs_diff(now) > SKEW_MS || !is_hex(nonce, 32..=64) {
            return false;
        }
        let Some(sig) = unhex(sig) else { return false };
        let Ok(mut inner) = self.inner.lock() else {
            return false;
        };
        let key = if id == MAIN {
            Some(inner.master.clone())
        } else {
            inner
                .clients
                .iter()
                .find(|(c, _)| c == id)
                .map(|(_, k)| k.clone())
        };
        let Some(key) = key else { return false };
        let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(key.as_bytes()) else {
            return false;
        };
        mac.update(message(method, path, ts, nonce, body).as_bytes());
        if mac.verify_slice(&sig).is_err() {
            return false;
        }
        // Only a valid signature spends its nonce, so nobody can burn another page's nonces.
        inner.seen.retain(|_, t| t.abs_diff(now) <= 2 * SKEW_MS);
        inner.seen.insert(format!("{id}.{nonce}"), at).is_none()
    }
}

/// What a page does (src/relay.ts), for this crate's tests.
#[cfg(test)]
pub(crate) mod testing {
    use super::*;

    pub fn sign(
        key: &str,
        id: &str,
        method: &str,
        path: &str,
        ts: u64,
        nonce: &str,
        body: &[u8],
    ) -> String {
        let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes()).unwrap();
        mac.update(message(method, path, &ts.to_string(), nonce, body).as_bytes());
        format!("{id}.{ts}.{nonce}.{}", hex(&mac.finalize().into_bytes()))
    }

    /// A pairing in a throwaway file.
    pub fn pairing() -> Pairing {
        let path = std::env::temp_dir().join(format!(
            "noveo-pairing-{}.json",
            uuid::Uuid::new_v4().simple()
        ));
        Pairing::load_from(path).unwrap()
    }

    /// A fresh signature by the menu token, good now.
    pub fn signed_now(p: &Pairing, method: &str, path: &str) -> String {
        sign(
            &p.master(),
            "main",
            method,
            path,
            now_ms(),
            &uuid::Uuid::new_v4().simple().to_string(),
            b"",
        )
    }
}

#[cfg(test)]
mod tests {
    use super::testing::{pairing, sign};
    use super::*;

    #[test]
    fn matches_what_the_page_signs() {
        // Computed with WebCrypto the way src/relay.ts signs: key "a"×64, POST /fetch, body "{}".
        let auth = sign(
            &"a".repeat(64),
            "main",
            "POST",
            "/fetch",
            1_800_000_000_000,
            &"0".repeat(32),
            b"{}",
        );
        assert!(
            auth.ends_with(".2fb1d30bbbffe875d86649b81ef938b53e21a8d277bdc338665ce590e7cf9df2"),
            "{auth}"
        );
    }

    #[test]
    fn accepts_a_paired_signature_once() {
        let p = pairing();
        let (id, key) = p.pair().unwrap();
        let now = 1_800_000_000_000;
        let nonce = "0123456789abcdef0123456789abcdef";
        let auth = sign(&key, &id, "POST", "/fetch", now, nonce, b"{}");
        assert!(p.verify_at("POST", "/fetch", &auth, b"{}", now));
        assert!(
            !p.verify_at("POST", "/fetch", &auth, b"{}", now),
            "replayed"
        );
    }

    #[test]
    fn refuses_tampering_staleness_and_strangers() {
        let p = pairing();
        let (id, key) = p.pair().unwrap();
        let now = 1_800_000_000_000;
        let nonce = "fedcba9876543210fedcba9876543210";
        let auth = sign(&key, &id, "POST", "/fetch", now, nonce, b"{}");
        assert!(
            !p.verify_at("POST", "/fetch", &auth, b"{\"x\":1}", now),
            "body changed"
        );
        assert!(
            !p.verify_at("POST", "/oauth/wait", &auth, b"{}", now),
            "path changed"
        );
        assert!(
            !p.verify_at("POST", "/fetch", &auth, b"{}", now + 2 * SKEW_MS),
            "stale"
        );
        assert!(
            !p.verify_at(
                "POST",
                "/fetch",
                &sign("00", &id, "POST", "/fetch", now, nonce, b"{}"),
                b"{}",
                now
            ),
            "wrong key"
        );
        assert!(
            !p.verify_at(
                "POST",
                "/fetch",
                &sign(
                    &key,
                    "abcdefabcdefabcd",
                    "POST",
                    "/fetch",
                    now,
                    nonce,
                    b"{}"
                ),
                b"{}",
                now
            ),
            "unknown id"
        );
        assert!(!p.verify_at("POST", "/fetch", "garbage", b"{}", now));
    }

    #[test]
    fn the_menu_token_signs_as_main_and_pairings_persist() {
        let p = pairing();
        let now = 1_800_000_000_000;
        let auth = sign(
            &p.master(),
            "main",
            "GET",
            "/",
            now,
            "00112233445566778899aabbccddeeff",
            b"",
        );
        assert!(p.verify_at("GET", "/", &auth, b"", now));
        let (id, key) = p.pair().unwrap();
        let again = Pairing::load_from(p.path.clone()).unwrap();
        assert_eq!(again.master(), p.master());
        assert!(again.verify_at(
            "GET",
            "/",
            &sign(
                &key,
                &id,
                "GET",
                "/",
                now,
                "ffeeddccbbaa99887766554433221100",
                b""
            ),
            b"",
            now
        ));
        let _ = std::fs::remove_file(&p.path);
    }

    #[test]
    fn keeps_only_the_latest_browsers() {
        let p = pairing();
        let first = p.pair().unwrap();
        for _ in 0..MAX_CLIENTS {
            p.pair().unwrap();
        }
        let now = 1_800_000_000_000;
        assert!(!p.verify_at(
            "GET",
            "/",
            &sign(
                &first.1,
                &first.0,
                "GET",
                "/",
                now,
                "00112233445566778899aabbccddeeff",
                b""
            ),
            b"",
            now
        ));
        let _ = std::fs::remove_file(&p.path);
    }
}
