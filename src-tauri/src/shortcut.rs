//! 全局快捷键文本的解析与规范化，例如 `Ctrl+Alt+C`。
//!
//! 设置里存的是规范化后的文本（修饰键顺序固定），注册时再换成 Win32 的修饰键与虚拟键码，
//! 这样前端只需要展示/录制字符串，校验和排序都在这里做。

/// 默认的录屏快捷键
pub const DEFAULT: &str = "Ctrl+Alt+C";

/// 修饰键
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Modifier {
    Ctrl,
    Alt,
    Shift,
    Win,
}

impl Modifier {
    fn name(self) -> &'static str {
        match self {
            Self::Ctrl => "Ctrl",
            Self::Alt => "Alt",
            Self::Shift => "Shift",
            Self::Win => "Win",
        }
    }

    fn order(self) -> u8 {
        match self {
            Self::Ctrl => 0,
            Self::Alt => 1,
            Self::Shift => 2,
            Self::Win => 3,
        }
    }
}

/// 解析后的快捷键
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Shortcut {
    pub modifiers: Vec<Modifier>,
    /// Win32 虚拟键码
    pub vk: u32,
    /// 规范化后的显示文本，如 `Ctrl+Alt+C`
    pub label: String,
}

/// 解析快捷键文本
///
/// 必须有一个主键；只给主键时要求它是不参与正常输入的键（F1–F24、小键盘、方向键等），
/// 否则注册成全局快捷键会让那个字符在别处打不出来。
pub fn parse(text: &str) -> Result<Shortcut, String> {
    let trimmed = text.trim();

    if trimmed.is_empty() {
        return Err("快捷键不能为空".into());
    }

    let mut modifiers: Vec<Modifier> = Vec::new();
    let mut key: Option<u32> = None;

    for token in trimmed.split('+').map(str::trim) {
        if token.is_empty() {
            return Err(format!("快捷键格式不正确：{text}"));
        }

        let lower = token.to_ascii_lowercase();

        if let Some(modifier) = modifier_of(&lower) {
            if !modifiers.contains(&modifier) {
                modifiers.push(modifier);
            }

            continue;
        }

        if key.is_some() {
            return Err(format!("快捷键只能有一个主键：{text}"));
        }

        key = Some(key_code(&lower).ok_or_else(|| format!("不认识的按键：{token}"))?);
    }

    let vk = key.ok_or_else(|| format!("快捷键缺少主键：{text}"))?;

    if modifiers.is_empty() && !standalone_allowed(vk) {
        return Err(format!(
            "{} 要搭配 Ctrl / Alt / Shift / Win 使用，单独按下会拦截正常输入",
            key_name(vk)
        ));
    }

    // 顺序固定，`Alt+Ctrl+C` 与 `Ctrl+Alt+C` 存成同一种写法
    modifiers.sort_by_key(|modifier| modifier.order());

    let mut label = String::new();

    for modifier in &modifiers {
        label.push_str(modifier.name());
        label.push('+');
    }

    label.push_str(&key_name(vk));

    Ok(Shortcut {
        modifiers,
        vk,
        label,
    })
}

/// 能不能单独当全局快捷键用：这些键不参与正常输入，被拦截也不会影响打字
fn standalone_allowed(vk: u32) -> bool {
    matches!(vk, 0x21..=0x28 | 0x2D..=0x2E | 0x60..=0x6F | 0x70..=0x87)
}

fn modifier_of(token: &str) -> Option<Modifier> {
    match token {
        "ctrl" | "control" => Some(Modifier::Ctrl),
        "alt" => Some(Modifier::Alt),
        "shift" => Some(Modifier::Shift),
        "win" | "super" | "meta" | "winleft" | "lwin" => Some(Modifier::Win),
        _ => None,
    }
}

fn key_code(token: &str) -> Option<u32> {
    if token.len() == 1 {
        let char = token.chars().next()?;

        if char.is_ascii_alphabetic() {
            return Some(char.to_ascii_uppercase() as u32);
        }

        if char.is_ascii_digit() {
            return Some(char as u32);
        }
    }

    if let Some(index) = token
        .strip_prefix('f')
        .and_then(|rest| rest.parse::<u32>().ok())
    {
        if (1..=24).contains(&index) {
            return Some(0x70 + index - 1);
        }
    }

    // 小键盘和主键盘是两套虚拟键码，`numpad5` 不等于 `5`
    if let Some(index) = token
        .strip_prefix("numpad")
        .and_then(|rest| rest.parse::<u32>().ok())
    {
        if index <= 9 {
            return Some(0x60 + index);
        }
    }

    let vk = match token {
        "space" => 0x20,
        "enter" | "return" => 0x0D,
        "tab" => 0x09,
        "esc" | "escape" => 0x1B,
        "backspace" | "back" => 0x08,
        "delete" | "del" => 0x2E,
        "insert" | "ins" => 0x2D,
        "home" => 0x24,
        "end" => 0x23,
        "pageup" | "pgup" => 0x21,
        "pagedown" | "pgdn" => 0x22,
        "up" => 0x26,
        "down" => 0x28,
        "left" => 0x25,
        "right" => 0x27,
        "numpadmultiply" => 0x6A,
        "numpadadd" => 0x6B,
        "numpadsubtract" => 0x6D,
        "numpaddecimal" => 0x6E,
        "numpaddivide" => 0x6F,
        "numpadenter" => 0x0D,
        _ => return None,
    };

    Some(vk)
}

fn key_name(vk: u32) -> String {
    match vk {
        0x41..=0x5A => (vk as u8 as char).to_string(),
        0x30..=0x39 => (vk as u8 as char).to_string(),
        0x60..=0x69 => format!("Numpad{}", vk - 0x60),
        0x6A => "NumpadMultiply".into(),
        0x6B => "NumpadAdd".into(),
        0x6D => "NumpadSubtract".into(),
        0x6E => "NumpadDecimal".into(),
        0x6F => "NumpadDivide".into(),
        0x70..=0x87 => format!("F{}", vk - 0x70 + 1),
        0x20 => "Space".into(),
        0x0D => "Enter".into(),
        0x09 => "Tab".into(),
        0x1B => "Esc".into(),
        0x08 => "Backspace".into(),
        0x2E => "Delete".into(),
        0x2D => "Insert".into(),
        0x24 => "Home".into(),
        0x23 => "End".into(),
        0x21 => "PageUp".into(),
        0x22 => "PageDown".into(),
        0x26 => "Up".into(),
        0x28 => "Down".into(),
        0x25 => "Left".into(),
        0x27 => "Right".into(),
        other => format!("{other:#04X}"),
    }
}

#[cfg(test)]
mod tests {
    use super::{DEFAULT, Modifier, parse};

    #[test]
    fn normalizes_modifier_order() {
        let shortcut = parse("alt+ctrl+c").expect("解析快捷键");

        assert_eq!(shortcut.label, "Ctrl+Alt+C");
        assert_eq!(shortcut.vk, 0x43);
        assert_eq!(shortcut.modifiers, vec![Modifier::Ctrl, Modifier::Alt]);
    }

    #[test]
    fn accepts_named_and_function_keys() {
        assert_eq!(
            parse("ctrl+shift+f8").expect("解析快捷键").label,
            "Ctrl+Shift+F8"
        );
        assert_eq!(parse("ctrl+f12").expect("解析快捷键").label, "Ctrl+F12");
        assert_eq!(parse("ctrl+space").expect("解析快捷键").label, "Ctrl+Space");
        assert_eq!(
            parse("win+alt+left").expect("解析快捷键").label,
            "Alt+Win+Left"
        );
    }

    #[test]
    fn keeps_numpad_apart_from_the_main_keyboard() {
        let numpad = parse("ctrl+numpad5").expect("解析快捷键");

        // 小键盘 5 是 0x65，主键盘 5 是 0x35
        assert_eq!(numpad.vk, 0x65);
        assert_eq!(numpad.label, "Ctrl+Numpad5");
        assert_eq!(
            parse("alt+numpadadd").expect("解析快捷键").label,
            "Alt+NumpadAdd"
        );
        assert_eq!(
            parse("ctrl+numpaddecimal").expect("解析快捷键").label,
            "Ctrl+NumpadDecimal"
        );
        // 小键盘回车和主键盘回车是同一个虚拟键码
        assert_eq!(
            parse("ctrl+numpadenter").expect("解析快捷键").label,
            "Ctrl+Enter"
        );
    }

    #[test]
    fn allows_single_keys_that_do_not_disturb_typing() {
        assert_eq!(parse("f8").expect("解析快捷键").label, "F8");
        assert_eq!(parse("numpad5").expect("解析快捷键").label, "Numpad5");
        assert_eq!(parse("home").expect("解析快捷键").label, "Home");
        assert_eq!(parse("delete").expect("解析快捷键").label, "Delete");

        // 会打断正常输入的键仍要求修饰键
        assert!(parse("a").is_err());
        assert!(parse("space").is_err());
        assert!(parse("enter").is_err());
    }

    #[test]
    fn rejects_incomplete_or_unknown_shortcuts() {
        assert!(parse("").is_err());
        assert!(parse("c").is_err());
        assert!(parse("ctrl").is_err());
        assert!(parse("ctrl+c+d").is_err());
        assert!(parse("ctrl+nope").is_err());
        assert_eq!(parse(DEFAULT).expect("默认快捷键可用").label, DEFAULT);
    }
}
