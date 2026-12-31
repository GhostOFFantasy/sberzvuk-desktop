use super::*;
use std::time::{SystemTime, UNIX_EPOCH};
use windows::core::w;

struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "Nova Иконки {}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&dir).unwrap();
        Self(dir)
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        for entry in fs::read_dir(&self.0).unwrap().flatten() {
            let _ = fs::remove_file(entry.path());
        }
        let _ = fs::remove_dir(&self.0);
    }
}
fn source() -> String {
    STANDARD.encode(include_bytes!("../../../src/renderer/brand.png"))
}

#[test]
fn rejects_bad_images_and_paths() {
    assert!(decode("not a png").is_err());
    assert!(decode(&STANDARD.encode(include_bytes!("../../icons/32x32.png"))).is_err());
    assert!(decode(&"a".repeat(480_001)).is_err());
    assert!(path_for(Path::new("."), "../../not-an-icon").is_none());
}

#[test]
fn ico_cache_and_all_sizes() {
    let dir = Temp::new();
    let (a, path) = cache(&dir.0, &source(), false).unwrap();
    let (b, alt) = cache(&dir.0, &source(), true).unwrap();
    assert_ne!(a, b);
    let bytes = fs::read(path).unwrap();
    assert_eq!(bytes, fs::read(alt).unwrap());
    assert_eq!(bytes[4] as usize, SIZES.len());
    let png = preview(&dir.0, &a).unwrap();
    assert_eq!(decode(&png).unwrap(), decode(&source()).unwrap());
    for (n, &size) in SIZES.iter().enumerate() {
        let start = 6 + n * 16;
        assert_eq!(bytes[start], size as u8);
        let at = u32::from_le_bytes(bytes[start + 12..start + 16].try_into().unwrap()) as usize;
        assert_eq!(
            image::load_from_memory(&bytes[at..])
                .unwrap()
                .into_rgba8()
                .dimensions(),
            (size, size)
        );
    }
}

#[test]
fn shell_links_only_change_for_this_binary() {
    let dir = Temp::new();
    let _com = Apartment::open().unwrap();
    let exe = std::env::current_exe().unwrap();
    let other = dir.0.join(exe.file_name().unwrap());
    let own = dir.0.join("Мой ярлык.lnk");
    let foreign = dir.0.join("Zvuk Nova.lnk");
    let (_, icon) = cache(&dir.0, &source(), false).unwrap();
    unsafe {
        for (link, target) in [(&own, &exe), (&foreign, &other)] {
            let l: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
            l.SetPath(&HSTRING::from(target.as_os_str())).unwrap();
            l.SetArguments(w!("--existing-argument")).unwrap();
            l.cast::<IPersistFile>()
                .unwrap()
                .Save(&HSTRING::from(link.as_os_str()), true)
                .unwrap();
        }
        let untouched = fs::read(&foreign).unwrap();
        let mut r = Report::default();
        visit(&dir.0, 0, &exe, &icon, true, &mut r);
        assert_eq!((r.found, r.updated, r.pinned, r.failed), (1, 1, 1, 0));
        assert_eq!(untouched, fs::read(&foreign).unwrap());
        let l: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
        l.cast::<IPersistFile>()
            .unwrap()
            .Load(&HSTRING::from(own.as_os_str()), STGM_READ)
            .unwrap();
        let mut buf = [0; 1024];
        let mut index = 1;
        l.GetIconLocation(&mut buf, &mut index).unwrap();
        assert_eq!((from_wide(&buf), index), (icon.clone(), 0));
        l.GetArguments(&mut buf).unwrap();
        assert_eq!(from_wide(&buf), PathBuf::from("--existing-argument"));
        let mut r = Report::default();
        visit(&dir.0, 0, &exe, &icon, false, &mut r);
        assert_eq!((r.found, r.updated, r.pinned, r.failed), (1, 0, 0, 0));
    }
}

#[test]
fn sets_both_icon_sizes_and_relaunch_metadata_without_showing_a_window() {
    let dir = Temp::new();
    let _com = Apartment::open().unwrap();
    let (_, icon) = cache(&dir.0, &source(), false).unwrap();
    let exe = std::env::current_exe().unwrap();
    unsafe {
        let hwnd = CreateWindowExW(
            WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            w!("STATIC"),
            w!(""),
            WS_POPUP,
            0,
            0,
            1,
            1,
            None,
            None,
            None,
            None,
        )
        .unwrap();
        assert!(!IsWindowVisible(hwnd).as_bool());
        assert!(set_hwnd(hwnd, &icon, Some(&exe)).unwrap());
        for which in 0..2 {
            assert_ne!(
                SendMessageW(hwnd, WM_GETICON, Some(WPARAM(which)), None).0,
                0
            );
        }
        let store: IPropertyStore = SHGetPropertyStoreForWindow(hwnd).unwrap();
        for (pid, expected) in [(3, format!("{},0", icon.display())), (5, model_id(&exe))] {
            let key = PROPERTYKEY {
                fmtid: GUID::from_u128(0x9f4c2855_9f79_4b39_a8d0_e1d42de1d5f3),
                pid,
            };
            let item = store.GetValue(&key).unwrap();
            assert_eq!(item.Anonymous.Anonymous.vt, VT_LPWSTR);
            let actual = item
                .Anonymous
                .Anonymous
                .Anonymous
                .pwszVal
                .to_string()
                .unwrap();
            assert_eq!(actual, expected);
        }
        assert!(!IsWindowVisible(hwnd).as_bool());
        DestroyWindow(hwnd).unwrap();
    }
}
