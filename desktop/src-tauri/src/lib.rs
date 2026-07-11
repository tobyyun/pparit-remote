//! 빠릿 데스크톱 리모트 — Tauri 백엔드
//!
//! 프론트엔드(웹뷰)가 릴레이 서버에서 받은 pr_command를 invoke("press_key")로
//! 전달하면, OS 수준 키보드 이벤트(enigo)로 변환해 현재 포커스된 앱에 주입한다.
//! PPT, Keynote, 구글 슬라이드 등 포커스된 어떤 프로그램이든 제어 가능.
//!
//! 보안: 임의 문자열 타이핑은 허용하지 않고, 아래 화이트리스트 키만 주입한다.

use enigo::{Direction::Click, Enigo, Key, Keyboard, Settings};

/// 키패드(action == "key")에서 허용하는 범용 키 화이트리스트
fn map_named(name: &str) -> Option<Key> {
    Some(match name {
        "ArrowUp" => Key::UpArrow,
        "ArrowDown" => Key::DownArrow,
        "ArrowLeft" => Key::LeftArrow,
        "ArrowRight" => Key::RightArrow,
        "Enter" => Key::Return,
        "Escape" => Key::Escape,
        "Space" => Key::Space,
        "Home" => Key::Home,
        "End" => Key::End,
        "PageUp" => Key::PageUp,
        "PageDown" => Key::PageDown,
        "F5" => Key::F5,
        "b" => Key::Unicode('b'),
        "w" => Key::Unicode('w'),
        "." => Key::Unicode('.'),
        d if d.len() == 1 && d.as_bytes()[0].is_ascii_digit() => {
            Key::Unicode(d.chars().next().unwrap())
        }
        _ => return None,
    })
}

/// 프레젠테이션 액션 → 키 매핑 (크롬 익스텐션 content.js와 동일한 의미)
fn map_action(action: &str, key: Option<&str>) -> Option<Key> {
    match action {
        "next" => Some(Key::RightArrow),
        "prev" => Some(Key::LeftArrow),
        "first" => Some(Key::Home),
        "last" => Some(Key::End),
        "blank" => Some(Key::Unicode('b')), // PPT/Keynote/구글슬라이드 공통 블랙스크린
        "key" => key.and_then(map_named),
        _ => None,
    }
}

#[tauri::command]
fn press_key(action: String, key: Option<String>) -> Result<(), String> {
    let k = map_action(&action, key.as_deref())
        .ok_or_else(|| format!("unsupported action/key: {action} {key:?}"))?;
    let mut enigo = Enigo::new(&Settings::default()).map_err(|e| e.to_string())?;
    enigo.key(k, Click).map_err(|e| e.to_string())
}

/// macOS: 손쉬운 사용(접근성) 권한 여부. 다른 OS는 항상 true.
#[tauri::command]
fn check_accessibility() -> bool {
    #[cfg(target_os = "macos")]
    {
        macos_accessibility_client::accessibility::application_is_trusted()
    }
    #[cfg(not(target_os = "macos"))]
    {
        true
    }
}

/// macOS: 접근성 권한 요청 시스템 프롬프트 표시. 다른 OS는 no-op.
#[tauri::command]
fn request_accessibility() -> bool {
    #[cfg(target_os = "macos")]
    {
        macos_accessibility_client::accessibility::application_is_trusted_with_prompt()
    }
    #[cfg(not(target_os = "macos"))]
    {
        true
    }
}

/// macOS: 시스템 설정의 '손쉬운 사용' 패널 열기. 다른 OS는 no-op.
#[tauri::command]
fn open_accessibility_settings() {
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
            .spawn();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn presentation_actions_map_to_keys() {
        assert_eq!(map_action("next", None), Some(Key::RightArrow));
        assert_eq!(map_action("prev", None), Some(Key::LeftArrow));
        assert_eq!(map_action("first", None), Some(Key::Home));
        assert_eq!(map_action("last", None), Some(Key::End));
        assert_eq!(map_action("blank", None), Some(Key::Unicode('b')));
    }

    #[test]
    fn generic_keys_require_whitelist() {
        assert_eq!(map_action("key", Some("ArrowUp")), Some(Key::UpArrow));
        assert_eq!(map_action("key", Some("Enter")), Some(Key::Return));
        assert_eq!(map_action("key", Some("Escape")), Some(Key::Escape));
        assert_eq!(map_action("key", Some("7")), Some(Key::Unicode('7')));
        assert_eq!(map_action("key", Some("0")), Some(Key::Unicode('0')));
        // 화이트리스트 밖 입력은 거부 (임의 타이핑 방지)
        assert_eq!(map_action("key", Some("a")), None);
        assert_eq!(map_action("key", Some("cmd+q")), None);
        assert_eq!(map_action("key", Some("")), None);
        assert_eq!(map_action("key", None), None);
        assert_eq!(map_action("type", Some("hello")), None);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            press_key,
            check_accessibility,
            request_accessibility,
            open_accessibility_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
