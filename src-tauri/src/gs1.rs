//! Keyboard-wedge scans from a Zebra DS22xx (and similar) in HID mode.
//!
//! The scanner types the symbol and does not send GS/FNC1 separators. It may
//! prefix an AIM identifier (`]d2`, `]E0`) or a stray control character. The
//! Windows hook also drops `]`, which leaves `D2` or `E0` stuck to the front.
//! Galinos indexes the Greek 13-digit `280…` barcode and the EAN-13 form of a
//! GTIN (no leading zero). It does not index the raw element string or the
//! 14-digit GTIN.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedScan {
    pub recognized: bool,
    /// Catalog / Galinos key. EAN-13 when the GTIN-14 starts with `0`.
    pub lookup_code: String,
    pub gtin14: Option<String>,
    pub serial: Option<String>,
    /// Expiry as `YYYY-MM-DD`.
    pub expiry: Option<String>,
    pub lot: Option<String>,
    /// Greek national ΕΟΦ / IFET barcode: 13 digits starting with `280`.
    pub national_eof: bool,
}

impl ParsedScan {
    fn unrecognized() -> Self {
        Self {
            recognized: false,
            lookup_code: String::new(),
            gtin14: None,
            serial: None,
            expiry: None,
            lot: None,
            national_eof: false,
        }
    }
}

/// Turns a wedge buffer into a lookup code plus the variable GS1 fields.
pub fn parse_scan(raw: &str) -> ParsedScan {
    let compact = prepare(raw);
    if compact.is_empty() {
        return ParsedScan::unrecognized();
    }
    if let Some(scan) = parse_gs1(&compact) {
        return scan;
    }
    if compact.chars().all(|c| c.is_ascii_digit()) {
        return parse_numeric(&compact);
    }
    ParsedScan::unrecognized()
}

fn prepare(raw: &str) -> String {
    let mut cleaned = String::new();
    for ch in raw.chars() {
        if ch.is_control() || ch.is_whitespace() || ch == '(' || ch == ')' {
            continue;
        }
        cleaned.push(ch);
    }
    strip_aim_prefix(&cleaned)
}

fn strip_aim_prefix(value: &str) -> String {
    let bytes = value.as_bytes();
    if bytes.len() >= 3
        && bytes[0] == b']'
        && bytes[1].is_ascii_alphabetic()
        && bytes[2].is_ascii_digit()
    {
        return strip_aim_prefix(&value[3..]);
    }
    // The keyboard hook keeps letters and drops `]`, so `]d2` arrives as `D2`.
    if bytes.len() >= 4 && value[2..].starts_with("01") {
        let head = &value[..2];
        if head.eq_ignore_ascii_case("d2")
            || head.eq_ignore_ascii_case("c1")
            || head.eq_ignore_ascii_case("q3")
        {
            return value[2..].to_string();
        }
    }
    if bytes.len() > 2 && value[..2].eq_ignore_ascii_case("e0") {
        let rest = &value[2..];
        if (8..=14).contains(&rest.len()) && rest.chars().all(|c| c.is_ascii_digit()) {
            return rest.to_string();
        }
    }
    value.to_string()
}

fn parse_numeric(code: &str) -> ParsedScan {
    if !(8..=14).contains(&code.len()) {
        return ParsedScan::unrecognized();
    }
    let (lookup_code, gtin14, national_eof) = normalize_gtin(code);
    ParsedScan {
        recognized: !lookup_code.is_empty(),
        lookup_code,
        gtin14,
        serial: None,
        expiry: None,
        lot: None,
        national_eof,
    }
}

fn parse_gs1(compact: &str) -> Option<ParsedScan> {
    if compact.len() < 16 || !compact.starts_with("01") || !compact.is_ascii() {
        return None;
    }
    let gtin14 = &compact[2..16];
    if !gtin14.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let (serial, expiry, lot) = parse_tail(&compact[16..]);
    let (lookup_code, _, national_eof) = normalize_gtin(gtin14);
    if lookup_code.is_empty() {
        return None;
    }
    Some(ParsedScan {
        recognized: true,
        lookup_code,
        gtin14: Some(gtin14.to_string()),
        serial,
        expiry,
        lot,
        national_eof,
    })
}

/// GTIN-14 with a leading zero is the EAN-13 Galinos actually searches.
/// `0280…` is the national 13-digit barcode with a GS1 indicator digit.
fn normalize_gtin(code: &str) -> (String, Option<String>, bool) {
    if code.len() == 14 && code.starts_with('0') {
        let ean = code[1..].to_string();
        let national = ean.starts_with("280");
        return (ean, Some(code.to_string()), national);
    }
    if code.len() == 13 && code.starts_with("280") {
        return (code.to_string(), None, true);
    }
    if code.len() == 14 {
        return (code.to_string(), Some(code.to_string()), false);
    }
    (code.to_string(), None, false)
}

fn parse_tail(tail: &str) -> (Option<String>, Option<String>, Option<String>) {
    if tail.is_empty() {
        return (None, None, None);
    }
    if let Some(hit) = find_expiry_then_lot(tail) {
        return hit;
    }
    if let Some(hit) = find_lot_then_expiry(tail) {
        return hit;
    }
    (nonempty(&strip_leading_ai21(tail)), None, None)
}

/// `(17)` YYMMDD then `(10)` lot. Serial is whatever came before, including digits.
fn find_expiry_then_lot(tail: &str) -> Option<(Option<String>, Option<String>, Option<String>)> {
    if !tail.is_ascii() {
        return None;
    }
    let bytes = tail.as_bytes();
    let mut index = 0;
    while index + 10 <= bytes.len() {
        if &bytes[index..index + 2] == b"17" {
            if let Some(expiry) = expiry_iso(&tail[index + 2..index + 8]) {
                if &bytes[index + 8..index + 10] == b"10" {
                    let serial = strip_leading_ai21(&tail[..index]);
                    let lot = &tail[index + 10..];
                    return Some((nonempty(&serial), Some(expiry), nonempty(lot)));
                }
            }
        }
        index += 1;
    }
    None
}

/// Reverse order: lot `(10)` then expiry `(17)` at the end of the tail.
fn find_lot_then_expiry(tail: &str) -> Option<(Option<String>, Option<String>, Option<String>)> {
    if !tail.is_ascii() || tail.len() < 8 || !tail.is_char_boundary(tail.len() - 8) {
        return None;
    }
    let split = tail.len() - 8;
    if &tail.as_bytes()[split..split + 2] != b"17" {
        return None;
    }
    let expiry = expiry_iso(&tail[split + 2..])?;
    let head = &tail[..split];
    if let Some(lot_at) = head.rfind("10") {
        let serial = strip_leading_ai21(&head[..lot_at]);
        let lot = &head[lot_at + 2..];
        if !lot.is_empty() {
            return Some((nonempty(&serial), Some(expiry), nonempty(lot)));
        }
    }
    Some((nonempty(&strip_leading_ai21(head)), Some(expiry), None))
}

fn strip_leading_ai21(value: &str) -> String {
    if let Some(rest) = value.strip_prefix("21") {
        rest.to_string()
    } else {
        value.to_string()
    }
}

fn nonempty(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn expiry_iso(yymmdd: &str) -> Option<String> {
    if yymmdd.len() != 6 || !yymmdd.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let yy: u32 = yymmdd[0..2].parse().ok()?;
    let month: u32 = yymmdd[2..4].parse().ok()?;
    let day: u32 = yymmdd[4..6].parse().ok()?;
    if !(1..=12).contains(&month) || day == 0 {
        return None;
    }
    let year = 2000 + yy;
    let max_day = days_in_month(year, month)?;
    if day > max_day {
        return None;
    }
    Some(format!("{year:04}-{month:02}-{day:02}"))
}

fn days_in_month(year: u32, month: u32) -> Option<u32> {
    Some(match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap(year) => 29,
        2 => 28,
        _ => return None,
    })
}

fn is_leap(year: u32) -> bool {
    year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CODE_NEUROBION: &str = "010800654071810021WEFF0BP6FA11728063010261197";
    const CODE_PANADOL: &str = "2802068202024";
    const CODE_ZIRCOS: &str = "010521200110208821910507508883351729073110602740";

    #[test]
    fn neurobion_datamatrix_keeps_the_digit_inside_the_serial() {
        let scan = parse_scan(CODE_NEUROBION);
        assert!(scan.recognized);
        assert_eq!(scan.gtin14.as_deref(), Some("08006540718100"));
        assert_eq!(scan.lookup_code, "8006540718100");
        assert_eq!(scan.serial.as_deref(), Some("WEFF0BP6FA1"));
        assert_eq!(scan.expiry.as_deref(), Some("2028-06-30"));
        assert_eq!(scan.lot.as_deref(), Some("261197"));
        assert!(!scan.national_eof);
    }

    #[test]
    fn panadol_linear_barcode_stays_the_national_code() {
        let scan = parse_scan(CODE_PANADOL);
        assert!(scan.recognized);
        assert!(scan.national_eof);
        assert_eq!(scan.lookup_code, "2802068202024");
        assert!(scan.gtin14.is_none());
        assert!(scan.serial.is_none());
        assert!(scan.expiry.is_none());
        assert!(scan.lot.is_none());
    }

    #[test]
    fn zircos_datamatrix_matches_the_printed_box() {
        let scan = parse_scan(CODE_ZIRCOS);
        assert!(scan.recognized);
        assert_eq!(scan.gtin14.as_deref(), Some("05212001102088"));
        assert_eq!(scan.lookup_code, "5212001102088");
        assert_eq!(scan.serial.as_deref(), Some("91050750888335"));
        assert_eq!(scan.expiry.as_deref(), Some("2029-07-31"));
        assert_eq!(scan.lot.as_deref(), Some("602740"));
        assert!(!scan.national_eof);
    }

    #[test]
    fn aim_prefix_control_character_and_parentheses_do_not_change_the_gtin() {
        let with_aim = parse_scan(&format!("]d2{CODE_ZIRCOS}"));
        let with_gs = parse_scan(&format!("\u{001d}{CODE_ZIRCOS}"));
        let with_parens = parse_scan("(01)05212001102088(21)91050750888335(17)290731(10)602740");
        let hook_dropped_bracket = parse_scan(&format!("D2{CODE_ZIRCOS}"));
        for scan in [with_aim, with_gs, with_parens, hook_dropped_bracket] {
            assert_eq!(scan.lookup_code, "5212001102088");
            assert_eq!(scan.serial.as_deref(), Some("91050750888335"));
            assert_eq!(scan.expiry.as_deref(), Some("2029-07-31"));
            assert_eq!(scan.lot.as_deref(), Some("602740"));
        }
        let neuro = parse_scan(&format!("]d2{CODE_NEUROBION}"));
        assert_eq!(neuro.serial.as_deref(), Some("WEFF0BP6FA1"));
        assert_eq!(neuro.lookup_code, "8006540718100");
    }

    #[test]
    fn ean_aim_prefix_does_not_corrupt_a_280_barcode() {
        for raw in ["E02802068202024", "]E02802068202024", "]e02802068202024"] {
            let scan = parse_scan(raw);
            assert_eq!(scan.lookup_code, CODE_PANADOL, "{raw}");
            assert!(scan.national_eof, "{raw}");
        }
    }

    #[test]
    fn reverse_lot_then_expiry_still_splits_a_numeric_serial() {
        let raw = "010521200110208821910507508883351060274017290731";
        let scan = parse_scan(raw);
        assert_eq!(scan.lookup_code, "5212001102088");
        assert_eq!(scan.serial.as_deref(), Some("91050750888335"));
        assert_eq!(scan.lot.as_deref(), Some("602740"));
        assert_eq!(scan.expiry.as_deref(), Some("2029-07-31"));
    }

    #[test]
    fn an_invalid_date_inside_the_serial_is_not_the_expiry() {
        let raw = "010521200110208821ABC179913321728063010LOT99";
        let scan = parse_scan(raw);
        assert_eq!(scan.serial.as_deref(), Some("ABC17991332"));
        assert_eq!(scan.expiry.as_deref(), Some("2028-06-30"));
        assert_eq!(scan.lot.as_deref(), Some("LOT99"));
    }

    #[test]
    fn a_raw_element_string_is_not_itself_a_lookup_code() {
        let scan = parse_scan(CODE_ZIRCOS);
        assert_ne!(scan.lookup_code, CODE_ZIRCOS);
        assert!(scan.lookup_code.len() <= 14);
        assert!(!parse_scan("not a barcode").recognized);
        assert!(!parse_scan("").recognized);
    }
}
