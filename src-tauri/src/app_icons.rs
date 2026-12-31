//! Значки окна и ярлыков Nova. Пути берём только из Windows, не из веб-интерфейса.
use super::{App, Store};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{
    codecs::ico::{IcoEncoder, IcoFrame},
    imageops, ExtendedColorType, ImageFormat, RgbaImage,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::cell::RefCell;
use std::ffi::OsString;
use std::fs;
use std::os::windows::{ffi::OsStringExt, fs::MetadataExt};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::WebviewWindow;
use windows::{
    core::{Interface, Owned, Result as WinResult, GUID, HSTRING},
    Win32::{
        Foundation::{HWND, LPARAM, PROPERTYKEY, WPARAM},
        Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT,
        System::{
            Com::{StructuredStorage::PROPVARIANT, *},
            Variant::VT_LPWSTR,
        },
        UI::{
            HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi},
            Shell::{PropertiesSystem::*, *},
            WindowsAndMessaging::*,
        },
    },
};

const MODES: &[&str] = &[
    "auto", "nova", "agata", "glass", "miku", "stage", "pulse", "ink", "chalk", "custom",
];
const SIZES: &[u32] = &[
    16, 20, 24, 28, 32, 36, 40, 44, 48, 56, 60, 64, 72, 80, 96, 128, 256,
];
const BAD_ICON: &str = "Не удалось прочитать значок. Выберите другой PNG или ICO.";
const SAVE_ERROR: &str = "Не удалось сохранить значок в папке Nova.";
const WINDOW_ERROR: &str = "Не удалось применить значок окна.";
const SETTING: &str = "appIcon";
static UPDATE: Mutex<()> = Mutex::new(());

// PNG поступает с локального холста. Не принимаем другие форматы и произвольные размеры.
fn decode(png: &str) -> Result<RgbaImage, &'static str> {
    if png.len() > 480_000 {
        return Err(BAD_ICON);
    }
    let bytes = STANDARD.decode(png).map_err(|_| BAD_ICON)?;
    if bytes.get(16..24) != Some(&[0, 0, 1, 0, 0, 0, 1, 0]) {
        return Err(BAD_ICON);
    }
    let image = image::load_from_memory_with_format(&bytes, ImageFormat::Png)
        .map_err(|_| BAD_ICON)?
        .into_rgba8();
    if image.dimensions() != (256, 256) || image.pixels().all(|p| p[3] == 0) {
        return Err(BAD_ICON);
    }
    Ok(image)
}

fn encode(image: &RgbaImage) -> Result<Vec<u8>, &'static str> {
    // Масштабируем с учётом альфа-канала, чтобы у тонких краёв не появлялся чёрный ореол.
    let mut premult = image.clone();
    for p in premult.pixels_mut() {
        let a = p[3] as u16;
        for c in &mut p.0[..3] {
            *c = ((*c as u16 * a + 127) / 255) as u8;
        }
    }
    let mut frames = Vec::new();
    for &side in SIZES {
        let mut scaled;
        let pixels = if side == 256 {
            image
        } else {
            scaled = imageops::resize(&premult, side, side, imageops::FilterType::Lanczos3);
            for p in scaled.pixels_mut() {
                let a = p[3] as u16;
                if a > 0 {
                    for c in &mut p.0[..3] {
                        *c = ((*c as u16 * 255 + a / 2) / a).min(255) as u8;
                    }
                }
            }
            &scaled
        };
        frames.push(
            IcoFrame::as_png(pixels.as_raw(), side, side, ExtendedColorType::Rgba8)
                .map_err(|_| BAD_ICON)?,
        );
    }
    let mut bytes = Vec::new();
    IcoEncoder::new(&mut bytes)
        .encode_images(&frames)
        .map_err(|_| BAD_ICON)?;
    Ok(bytes)
}

fn path_for(dir: &Path, key: &str) -> Option<PathBuf> {
    (key.len() == 32 && key.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| dir.join(format!("{key}.ico")))
}

fn preview(dir: &Path, key: &str) -> Option<String> {
    let path = path_for(dir, key)?;
    if fs::metadata(&path).ok()?.len() > 2_000_000 {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    // У нашего ICO последним идёт несжатый по размеру PNG 256 x 256.
    let offset = 6 + 16 * (SIZES.len() - 1);
    let at = u32::from_le_bytes(bytes.get(offset + 12..offset + 16)?.try_into().ok()?) as usize;
    let png = bytes.get(at..)?;
    if png.len() > 350_000 || !png.starts_with(b"\x89PNG\r\n\x1a\n") {
        return None;
    }
    Some(STANDARD.encode(png))
}

fn cache(dir: &Path, png: &str, alt: bool) -> Result<(String, PathBuf), &'static str> {
    let image = decode(png)?;
    let hash = Sha256::new()
        .chain_update(b"nova-icon-v1")
        .chain_update([alt as u8])
        .chain_update(image.as_raw())
        .finalize();
    let key = format!("{hash:x}")[..32].to_owned();
    let path = path_for(dir, &key).ok_or(SAVE_ERROR)?;
    if preview(dir, &key).is_none() {
        fs::create_dir_all(dir).map_err(|_| SAVE_ERROR)?;
        let tmp = dir.join(format!("{key}-{}.tmp", std::process::id()));
        fs::write(&tmp, encode(&image)?).map_err(|_| SAVE_ERROR)?;
        fs::rename(&tmp, &path).map_err(|_| SAVE_ERROR)?;
    }
    Ok((key, path))
}

fn model_id(exe: &Path) -> String {
    if exe
        .file_name()
        .is_some_and(|s| s.eq_ignore_ascii_case("zvuk-glass.exe"))
    {
        return "com.zvukglass.app".into();
    }
    // Отдельная сборка не объединяется с установленной в одну кнопку.
    let hash = format!("{:x}", Sha256::digest(exe.to_string_lossy().as_bytes()));
    format!("com.zvukglass.app.{}", &hash[..12])
}

unsafe fn prop(store: &IPropertyStore, pid: u32, value: &str) -> WinResult<()> {
    let key = PROPERTYKEY {
        fmtid: GUID::from_u128(0x9f4c2855_9f79_4b39_a8d0_e1d42de1d5f3),
        pid,
    };
    // Drop у PROPVARIANT освобождает VT_LPWSTR через CoTaskMemFree.
    let text = SHStrDupW(&HSTRING::from(value))?;
    let mut v = PROPVARIANT::default();
    let data = &mut *v.Anonymous.Anonymous;
    data.vt = VT_LPWSTR;
    data.Anonymous.pwszVal = text;
    store.SetValue(&key, &v)
}

unsafe fn relaunch(hwnd: HWND, exe: &Path, icon: &Path) -> WinResult<()> {
    let properties: IPropertyStore = SHGetPropertyStoreForWindow(hwnd)?;
    prop(&properties, 2, &format!("\"{}\"", exe.display()))?;
    prop(&properties, 3, &format!("{},0", icon.display()))?;
    prop(&properties, 4, "Zvuk Nova")?;
    // Windows читает свойства перезапуска при назначении AppUserModelID.
    prop(&properties, 5, &model_id(exe))?;
    Ok(())
}

thread_local! {
    // Владеем только своими HICON. Старые значки Tauri освобождает сам.
    static ICONS:RefCell<Vec<Owned<HICON>>>=const {RefCell::new(Vec::new())};
}

fn set_window(win: &WebviewWindow, path: &Path, exe: Option<&Path>) -> Result<bool, &'static str> {
    let hwnd = HWND(win.hwnd().map_err(|_| WINDOW_ERROR)?.0 as _);
    set_hwnd(hwnd, path, exe)
}

fn set_hwnd(hwnd: HWND, path: &Path, exe: Option<&Path>) -> Result<bool, &'static str> {
    let file = HSTRING::from(path.as_os_str());
    unsafe {
        let dpi = GetDpiForWindow(hwnd).max(96);
        let mut next = Vec::new();
        for metric in [SM_CXSMICON, SM_CXICON] {
            let size = GetSystemMetricsForDpi(metric, dpi);
            let image = LoadImageW(None, &file, IMAGE_ICON, size, size, LR_LOADFROMFILE)
                .map_err(|_| WINDOW_ERROR)?;
            next.push(Owned::new(HICON(image.0)));
        }
        let shell_ok = exe.is_none_or(|exe| relaunch(hwnd, exe, path).is_ok());
        for (which, icon) in next.iter().enumerate() {
            SendMessageW(
                hwnd,
                WM_SETICON,
                Some(WPARAM(which)),
                Some(LPARAM(icon.0 as _)),
            );
        }
        ICONS.with(|icons| icons.replace(next));
        Ok(shell_ok)
    }
}

pub(super) fn restore(win: &WebviewWindow, store: &Store, portable: bool) {
    let state = store.get(SETTING);
    let Some(path) = state["current"]
        .as_str()
        .and_then(|k| path_for(&store.dir.join("app-icons"), k))
    else {
        return;
    };
    let exe = std::env::current_exe().ok().filter(|_| !portable);
    let _ = set_window(win, &path, exe.as_deref());
}

fn from_wide(s: &[u16]) -> PathBuf {
    PathBuf::from(OsString::from_wide(
        &s[..s.iter().position(|v| *v == 0).unwrap_or(s.len())],
    ))
}

fn same_file(a: &Path, b: &Path) -> bool {
    a.as_os_str().eq_ignore_ascii_case(b.as_os_str())
        || match (a.to_str(), b.to_str()) {
            (Some(x), Some(y)) => x.to_lowercase() == y.to_lowercase(),
            _ => false,
        }
}
fn notify(path: &Path) {
    let name = HSTRING::from(path.as_os_str());
    unsafe {
        SHChangeNotify(
            SHCNE_UPDATEITEM,
            SHCNF_PATHW | SHCNF_FLUSHNOWAIT,
            Some(name.as_ptr().cast()),
            None,
        )
    }
}

#[derive(Default, Debug)]
struct Report {
    found: usize,
    updated: usize,
    failed: usize,
    pinned: usize,
}

// Никакого Resolve(): не запускаем цель, не ищем её по сети, не меняем аргументы и рабочую папку.
unsafe fn sync_link(
    path: &Path,
    exe: &Path,
    icon: &Path,
    pinned: bool,
    report: &mut Report,
) -> WinResult<()> {
    let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
    let file: IPersistFile = link.cast()?;
    let name = HSTRING::from(path.as_os_str());
    file.Load(&name, STGM_READ)?;
    let mut buffer = vec![0u16; 32768];
    link.GetPath(&mut buffer, std::ptr::null_mut(), SLGP_RAWPATH.0 as _)?;
    if !same_file(&from_wide(&buffer), exe) {
        return Ok(());
    }
    report.found += 1;
    if pinned {
        report.pinned += 1;
    }
    let mut index = 0;
    buffer.fill(0);
    if link.GetIconLocation(&mut buffer, &mut index).is_ok()
        && index == 0
        && same_file(&from_wide(&buffer), icon)
    {
        return Ok(());
    }
    let mut save = || -> WinResult<()> {
        file.Load(&name, STGM_READWRITE)?;
        buffer.fill(0);
        link.GetPath(&mut buffer, std::ptr::null_mut(), SLGP_RAWPATH.0 as _)?;
        if !same_file(&from_wide(&buffer), exe) {
            return Err(windows::core::Error::from(
                windows::Win32::Foundation::E_ABORT,
            ));
        }
        link.SetIconLocation(&HSTRING::from(icon.as_os_str()), 0)?;
        let properties: IPropertyStore = link.cast()?;
        prop(&properties, 5, &model_id(exe))?;
        file.Save(&name, true)?;
        Ok(())
    };
    if save().is_err() {
        report.failed += 1;
    } else {
        report.updated += 1;
        notify(path);
    }
    Ok(())
}

fn visit(dir: &Path, depth: u8, exe: &Path, icon: &Path, pinned: bool, report: &mut Report) {
    let Ok(items) = fs::read_dir(dir) else { return };
    for entry in items.flatten() {
        let path = entry.path();
        let is_link = path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("lnk"));
        if !is_link && (depth == 0 || !entry.file_type().is_ok_and(|t| t.is_dir())) {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 {
            continue;
        }
        if depth > 0 && meta.is_dir() {
            visit(&path, depth - 1, exe, icon, pinned, report)
        } else if is_link && meta.is_file() && meta.len() < 1_048_576 {
            unsafe {
                let _ = sync_link(&path, exe, icon, pinned, report);
            }
        }
    }
}

fn folder(id: &GUID) -> Option<PathBuf> {
    unsafe {
        let path = SHGetKnownFolderPath(id, KF_FLAG_DONT_VERIFY, None).ok()?;
        let dir = PathBuf::from(OsString::from_wide(path.as_wide()));
        CoTaskMemFree(Some(path.0.cast()));
        Some(dir)
    }
}

struct Apartment;
impl Apartment {
    fn open() -> WinResult<Self> {
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()? };
        Ok(Self)
    }
}
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() }
    }
}

fn shortcuts(exe: &Path, icon: &Path) -> Report {
    let mut report = Report::default();
    let Ok(_com) = Apartment::open() else {
        report.failed += 1;
        return report;
    };
    notify(icon);
    if let Some(dir) = folder(&FOLDERID_UserPinned) {
        visit(&dir.join("TaskBar"), 0, exe, icon, true, &mut report);
        visit(
            &dir.join("ImplicitAppShortcuts"),
            1,
            exe,
            icon,
            true,
            &mut report,
        );
    }
    for (id, depth) in [(FOLDERID_Desktop, 0), (FOLDERID_Programs, 2)] {
        if let Some(dir) = folder(&id) {
            visit(&dir, depth, exe, icon, false, &mut report);
        }
    }
    report
}

// Новая сборка может заново создать ярлыки. При обычном запуске не обходим меню «Пуск».
fn install_stamp(exe: &Path) -> Option<String> {
    let info = exe.metadata().ok()?;
    Some(format!(
        "{}-{}-{}-{}",
        env!("CARGO_PKG_VERSION"),
        model_id(exe),
        info.last_write_time(),
        info.len()
    ))
}

pub(super) fn update(
    app: &App,
    win: WebviewWindow,
    mode: Option<String>,
    png: Option<String>,
    refresh: bool,
) -> Result<Value, String> {
    let _guard = UPDATE.lock().map_err(|_| WINDOW_ERROR)?;
    let dir = app.store.dir.join("app-icons");
    let previous = app.store.get(SETTING);
    let custom = previous["custom"].as_str();
    let isolated =
        app.args.portable || app.args.screenshot.is_some() || app.args.account_test.is_some();
    let Some(mode) = mode else {
        return Ok(json!({
            "mode":previous["mode"].as_str().filter(|s|MODES.contains(s)),
            "custom":custom.and_then(|key|preview(&dir,key)),
            "isolated":isolated
        }));
    };
    if !MODES.contains(&mode.as_str()) {
        return Err(BAD_ICON.into());
    }
    // Повторная синхронизация чередует два пути, не накапливая бесконечные копии.
    let alt = previous["alternate"].as_bool().unwrap_or(false) ^ refresh;
    let (key, path) = cache(&dir, &png.ok_or(BAD_ICON)?, alt)?;
    let target = if isolated {
        None
    } else {
        Some(std::env::current_exe().map_err(|_| WINDOW_ERROR)?)
    };
    let (tx, rx) = std::sync::mpsc::channel();
    let display = path.clone();
    let exe = target.clone();
    let handle = win.clone();
    win.run_on_main_thread(move || {
        let _ = tx.send(set_window(&handle, &display, exe.as_deref()));
    })
    .map_err(|_| WINDOW_ERROR)?;
    let shell_ok = rx.recv().map_err(|_| WINDOW_ERROR)??;
    let custom = if mode == "custom" {
        Some(key.as_str())
    } else {
        custom
    };
    let stamp = target.as_deref().and_then(install_stamp);
    let already_synced = !refresh
        && previous["current"].as_str() == Some(key.as_str())
        && stamp.is_some()
        && previous["synced"].as_str() == stamp.as_deref();
    let mut state = json!({"mode":mode,"current":key,"custom":custom,"alternate":alt});
    if already_synced {
        state["synced"] = json!(stamp);
    }
    if previous != state {
        app.store.set(SETTING, state.clone());
    }
    let report = target
        .filter(|_| !already_synced)
        .map(|exe| shortcuts(&exe, &path))
        .unwrap_or_default();
    if !already_synced && report.failed == 0 && shell_ok && stamp.is_some() {
        state["synced"] = json!(stamp);
        app.store.set(SETTING, state);
    }
    Ok(
        json!({"cached":already_synced,"found":report.found,"updated":report.updated,"pinned":report.pinned,
        "failed":report.failed,"shell":shell_ok,"isolated":isolated}),
    )
}

#[cfg(test)]
mod tests;
