//! Пакеты ZIP (store). Индекс и SHA-256 вшиты в исполняемый файл. Пути из
//! архива не распаковываются и не передаются файловой системе.
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    borrow::Cow,
    collections::HashMap,
    fs::{self, File},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::LazyLock,
    time::Duration,
};
use tauri::http::{Request, Response};

#[derive(Deserialize)]
struct Entry {
    offset: u64,
    size: usize,
    sha256: String,
}
#[derive(Deserialize)]
struct Pack {
    id: String,
    name: String,
    title: String,
    description: String,
    version: String,
    size: u64,
    sha256: String,
    files: HashMap<String, Entry>,
}
static PACKS: LazyLock<Vec<Pack>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../dist/packs/index.json")).expect("pack index")
});

fn pack(id: &str) -> Result<&'static Pack, String> {
    PACKS
        .iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "Нет такой игры".into())
}
fn sidecar(p: &Pack) -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let path = exe.parent()?.join(&p.name);
    path.is_file().then_some(path)
}
fn verify(path: &Path, p: &Pack) -> bool {
    let Ok(mut f) = File::open(path) else {
        return false;
    };
    if f.metadata().map(|m| m.len()).ok() != Some(p.size) {
        return false;
    }
    let mut sha = Sha256::new();
    std::io::copy(&mut f, &mut sha).ok() == Some(p.size)
        && format!("{:x}", sha.finalize()) == p.sha256
}

pub struct Games {
    root: PathBuf,
    lock: tokio::sync::Mutex<()>,
}
impl Games {
    pub fn new(dir: &Path) -> Self {
        Self {
            root: dir.join("game-packs"),
            lock: tokio::sync::Mutex::new(()),
        }
    }
    fn file(&self, p: &Pack) -> PathBuf {
        self.root.join(format!("{}.zip", p.id))
    }
    pub fn list(&self, check: bool) -> Value {
        let games = PACKS
            .iter()
            .map(|p| {
                let path = self.file(p);
                let exists = path.is_file();
                let installed = if check {
                    verify(&path, p)
                } else {
                    fs::metadata(path).is_ok_and(|m| m.len() == p.size)
                };
                json!({
                    "id": p.id, "title": p.title, "description": p.description,
                    "size": p.size, "installed": installed, "exists": exists,
                    "local": sidecar(p).is_some()
                })
            })
            .collect();
        Value::Array(games)
    }
    // При ошибке обновления предыдущий пакет остаётся доступен.
    pub async fn install(&self, id: &str) -> Result<(), String> {
        let p = pack(id)?;
        let _guard = self
            .lock
            .try_lock()
            .map_err(|_| "Дождитесь окончания установки")?;
        fs::create_dir_all(&self.root).map_err(|_| "Не удалось создать папку для игр")?;
        let tmp = self.file(p).with_extension("part");
        let result = self.download(p, &tmp).await;
        if result.is_err() {
            let _ = fs::remove_file(tmp);
        }
        result
    }
    async fn download(&self, p: &Pack, tmp: &Path) -> Result<(), String> {
        const WRITE: &str = "Не удалось записать игру. Проверьте свободное место.";
        const BAD: &str = "Проверка пакета не пройдена. Нужен ZIP для этой версии плеера.";
        let mut out = File::create(tmp).map_err(|_| WRITE)?;
        let mut n = 0u64;
        let mut hash = Sha256::new();
        let mut push = |bytes: &[u8]| -> Result<(), String> {
            n += bytes.len() as u64;
            if n > p.size {
                return Err(BAD.into());
            }
            hash.update(bytes);
            out.write_all(bytes).map_err(|_| WRITE.into())
        };
        if let Some(path) = sidecar(p) {
            let mut f = File::open(path).map_err(|_| "Не удалось открыть ZIP рядом с плеером")?;
            let mut buf = vec![0; 65536];
            loop {
                let len = f.read(&mut buf).map_err(|_| BAD)?;
                if len == 0 {
                    break;
                }
                push(&buf[..len])?;
            }
        } else {
            let url = format!(
                "https://github.com/GhostOFFantasy/sberzvuk-desktop/releases/download/v{}/{}",
                p.version, p.name
            );
            let client = crate::net::builder()
                .timeout(Duration::from_secs(180))
                .build()
                .map_err(|_| "Нет соединения")?;
            let mut response = client
                .get(url)
                .send()
                .await
                .map_err(|_| "Нет связи с GitHub. Проверьте интернет и повторите.")?;
            // The local 5.1 build can reuse the byte-identical published game before its release.
            if response.status().as_u16() == 404 && p.version == "5.1.0" && p.id == "resonance"
                && p.sha256 == "185977e7737e1b9ce559191ab33ce48cfd71a54592a9f76f71d27fab18f0d0ed"
            {
                response = client
                    .get("https://github.com/GhostOFFantasy/sberzvuk-desktop/releases/download/v5.0.0/game-resonance-5.0.0.zip")
                    .send().await.map_err(|_| "Нет связи с GitHub")?;
            }
            if !response.status().is_success() {
                return Err(format!(
                    "Пакет недоступен на GitHub. Можно положить {} рядом с программой и повторить.",
                    p.name
                ));
            }
            while let Some(bytes) = response
                .chunk()
                .await
                .map_err(|_| "Загрузка прервалась. Попробуйте ещё раз.")?
            {
                push(&bytes)?
            }
        }
        if n != p.size || format!("{:x}", hash.finalize()) != p.sha256 {
            return Err(BAD.into());
        }
        out.sync_all().map_err(|_| WRITE)?;
        drop(out);
        fs::rename(tmp, self.file(p)).map_err(|_| WRITE.into())
    }
    pub fn remove(&self, id: &str) -> Result<(), String> {
        let p = pack(id)?;
        let _guard = self
            .lock
            .try_lock()
            .map_err(|_| "Дождитесь окончания установки")?;
        let path = self.file(p);
        for name in [path.with_extension("part"), path] {
            match fs::remove_file(name) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(_) => return Err("Не удалось удалить пакет. Закройте игру и повторите.".into()),
            }
        }
        Ok(())
    }
    fn read(&self, p: &Pack, e: &Entry) -> Option<Vec<u8>> {
        let mut f = File::open(self.file(p)).ok()?;
        f.seek(SeekFrom::Start(e.offset)).ok()?;
        let mut data = vec![0; e.size];
        f.read_exact(&mut data).ok()?;
        (format!("{:x}", Sha256::digest(&data)) == e.sha256).then_some(data)
    }
    pub fn serve(&self, request: Request<Vec<u8>>, response: &mut Response<Cow<'static, [u8]>>) {
        let path = request.uri().path().trim_start_matches('/');
        if !path.starts_with("resonance/") && path != "assets/agata065/agata.bin" {
            return;
        }
        for p in PACKS.iter() {
            if let Some(e) = p.files.get(path) {
                let mime = if path.ends_with(".js") {
                    "text/javascript; charset=utf-8"
                } else if path.ends_with(".css") {
                    "text/css"
                } else {
                    "application/octet-stream"
                };
                let mut r = Response::builder()
                    .header("Cache-Control", "no-store")
                    .header("X-Content-Type-Options", "nosniff");
                *response = if let Some(bytes) = self.read(p, e) {
                    r = r.header("Content-Type", mime);
                    r.body(Cow::Owned(bytes)).unwrap()
                } else {
                    r.status(404).body(Cow::default()).unwrap()
                };
                return;
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn package_read_and_remove() {
        let root = std::env::temp_dir().join(format!("nova-games-{}", std::process::id()));
        let games = Games::new(&root);
        fs::create_dir_all(&games.root).unwrap();
        assert!(games.remove("../").is_err());
        assert_eq!(PACKS.len(), 1);
        assert_eq!(PACKS[0].id, "resonance");
        for p in PACKS.iter() {
            let path = games.file(p);
            fs::copy(
                Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("../dist/packs")
                    .join(&p.name),
                &path,
            )
            .unwrap();
            assert!(verify(&path, p));
            for e in p.files.values() {
                assert!(games.read(p, e).is_some())
            }
            let entry = p.files.values().find(|e| e.size > 0).unwrap();
            let mut f = File::options().write(true).open(&path).unwrap();
            f.seek(SeekFrom::Start(entry.offset)).unwrap();
            f.write_all(&[games.read(p, entry).unwrap()[0] ^ 1])
                .unwrap();
            drop(f);
            assert!(!verify(&path, p));
            assert!(games.read(p, entry).is_none());
            games.remove(&p.id).unwrap();
            assert!(!path.exists());
        }
        let _ = fs::remove_dir(&games.root);
        let _ = fs::remove_dir(root);
    }
}
