use super::{CutMode, PrintDensity};

/// ESC/POS byte-level encoder for 80mm / 58mm thermal receipt printers (e.g., Xprinter XP-851).
///
/// Rendering Arabic text as a monochrome raster bitmap (`GS v 0`) avoids broken codepages,
/// disconnected letters, and reversed BiDi text across different printer firmware revisions.
pub struct EscPosEncoder {
    buf: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TextAlign {
    Left = 0,
    Center = 1,
    Right = 2,
}

pub const MAX_WIDTH_BYTES: u16 = 96; // 768 dots safety ceiling
pub const MAX_HEIGHT_PX: u32 = 16_000; // Prevent runaway memory allocation
pub const RASTER_BAND_MAX_HEIGHT: u16 = 255; // Safe chunk height for XP-851 / generic ESC/POS buffers

impl Default for EscPosEncoder {
    fn default() -> Self {
        Self::new()
    }
}

impl EscPosEncoder {
    pub fn new() -> Self {
        Self {
            buf: Vec::with_capacity(4096),
        }
    }

    pub fn with_capacity(cap: usize) -> Self {
        Self {
            buf: Vec::with_capacity(cap),
        }
    }

    /// ESC @ — Initialize printer state and clear buffer.
    pub fn init(&mut self) -> &mut Self {
        self.buf.extend_from_slice(&[0x1B, 0x40]);
        self
    }

    /// ESC a n — Set justification (0 = left, 1 = center, 2 = right).
    pub fn align(&mut self, align: TextAlign) -> &mut Self {
        self.buf.extend_from_slice(&[0x1B, 0x61, align as u8]);
        self
    }

    /// ESC E n — Emphasized (bold) mode.
    pub fn bold(&mut self, enabled: bool) -> &mut Self {
        self.buf
            .extend_from_slice(&[0x1B, 0x45, u8::from(enabled)]);
        self
    }

    /// GS ! n — Select character size multiplier (1..=8 each axis).
    pub fn font_size(&mut self, width_mult: u8, height_mult: u8) -> &mut Self {
        let w = width_mult.clamp(1, 8) - 1;
        let h = height_mult.clamp(1, 8) - 1;
        self.buf.extend_from_slice(&[0x1D, 0x21, (w << 4) | h]);
        self
    }

    /// ESC 3 n — Set line spacing in dots (0..=255).
    pub fn line_spacing(&mut self, dots: u8) -> &mut Self {
        self.buf.extend_from_slice(&[0x1B, 0x33, dots]);
        self
    }

    /// ESC 2 — Restore default line spacing.
    pub fn default_line_spacing(&mut self) -> &mut Self {
        self.buf.extend_from_slice(&[0x1B, 0x32]);
        self
    }

    /// ESC 7 n1 n2 n3 — Safe heating density tuning supported by many Xprinter/POS-80 firmwares.
    /// Skipped for Normal to avoid sending unnecessary vendor-specific sequences.
    pub fn apply_density(&mut self, density: PrintDensity) -> &mut Self {
        match density {
            PrintDensity::Light => {
                // Heating dots = 7, heating time = 60, heating interval = 2
                self.buf
                    .extend_from_slice(&[0x1B, 0x37, 0x07, 0x3C, 0x02]);
            }
            PrintDensity::Normal => {
                // Rely on printer firmware default for maximum XP-851 compatibility.
            }
            PrintDensity::Dark => {
                // Heating dots = 7, heating time = 120, heating interval = 2
                self.buf
                    .extend_from_slice(&[0x1B, 0x37, 0x07, 0x78, 0x02]);
            }
        }
        self
    }

    /// Append plain ASCII/UTF-8 bytes with newline (for test slips & diagnostic headers).
    pub fn text_line(&mut self, line: &str) -> &mut Self {
        self.buf.extend_from_slice(line.as_bytes());
        self.buf.push(0x0A);
        self
    }

    /// ESC d n — Print and feed `lines` lines.
    pub fn feed_lines(&mut self, lines: u8) -> &mut Self {
        let clamped = lines.min(20);
        self.buf.extend_from_slice(&[0x1B, 0x64, clamped]);
        self
    }

    /// GS v 0 m xL xH yL yH d1..dk — Print raster bit image, automatically chunked into
    /// horizontal bands <= `RASTER_BAND_MAX_HEIGHT` rows to prevent thermal buffer overflow.
    pub fn raster_bitmap(
        &mut self,
        width_bytes: u16,
        height_px: u32,
        data: &[u8],
    ) -> Result<&mut Self, String> {
        if width_bytes == 0 || width_bytes > MAX_WIDTH_BYTES {
            return Err(format!(
                "Invalid raster width_bytes: {width_bytes} (expected 1..={MAX_WIDTH_BYTES})"
            ));
        }
        if height_px == 0 || height_px > MAX_HEIGHT_PX {
            return Err(format!(
                "Invalid raster height_px: {height_px} (expected 1..={MAX_HEIGHT_PX})"
            ));
        }
        let expected_len = (width_bytes as usize)
            .checked_mul(height_px as usize)
            .ok_or_else(|| "Raster buffer size overflow".to_string())?;
        if data.len() != expected_len {
            return Err(format!(
                "Raster payload length mismatch: got {} bytes, expected {expected_len}",
                data.len()
            ));
        }

        let wb = width_bytes as usize;
        let xl = (width_bytes & 0xFF) as u8;
        let xh = ((width_bytes >> 8) & 0xFF) as u8;
        let mut row = 0usize;
        let total_rows = height_px as usize;

        while row < total_rows {
            let remaining = total_rows - row;
            let band_h = remaining.min(RASTER_BAND_MAX_HEIGHT as usize);
            let yl = (band_h & 0xFF) as u8;
            let yh = ((band_h >> 8) & 0xFF) as u8;

            let start = row * wb;
            let end = start + band_h * wb;

            // Mode 0 = normal 1x1 dots
            self.buf
                .extend_from_slice(&[0x1D, 0x76, 0x30, 0x00, xl, xh, yl, yh]);
            self.buf.extend_from_slice(&data[start..end]);

            row += band_h;
        }

        Ok(self)
    }

    /// GS ( k — Native ESC/POS QR code (Model 2, ECC Level M) for safe invoice references.
    pub fn qr_code(&mut self, payload: &str, module_size: u8) -> Result<&mut Self, String> {
        let trimmed = payload.trim();
        if trimmed.is_empty() || trimmed.len() > 256 {
            return Err("QR payload length must be between 1 and 256 bytes".to_string());
        }
        let bytes = trimmed.as_bytes();
        let size = module_size.clamp(2, 10);

        // Function 165: Select model 2
        self.buf
            .extend_from_slice(&[0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]);
        // Function 167: Set module size
        self.buf
            .extend_from_slice(&[0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, size]);
        // Function 169: Set error correction level M (49)
        self.buf
            .extend_from_slice(&[0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x45, 0x31]);
        // Function 180: Store data
        let store_len = bytes.len() + 3;
        let pl = (store_len & 0xFF) as u8;
        let ph = ((store_len >> 8) & 0xFF) as u8;
        self.buf
            .extend_from_slice(&[0x1D, 0x28, 0x6B, pl, ph, 0x31, 0x50, 0x30]);
        self.buf.extend_from_slice(bytes);
        // Function 181: Print QR code
        self.buf
            .extend_from_slice(&[0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x51, 0x30]);
        Ok(self)
    }

    /// GS k — Code-128 barcode command (safe alphanumeric invoice ID).
    pub fn barcode_code128(&mut self, value: &str, height_dots: u8) -> Result<&mut Self, String> {
        let trimmed = value.trim();
        if trimmed.is_empty()
            || trimmed.len() > 48
            || !trimmed.bytes().all(|b| (0x20..=0x7E).contains(&b))
        {
            return Err("Code-128 barcode must contain 1..=48 printable ASCII chars".to_string());
        }
        // GS h n — barcode height
        self.buf
            .extend_from_slice(&[0x1D, 0x68, height_dots.clamp(24, 160)]);
        // GS w n — bar width
        self.buf.extend_from_slice(&[0x1D, 0x77, 0x02]);
        // GS H n — HRI text below barcode
        self.buf.extend_from_slice(&[0x1D, 0x48, 0x02]);
        // Code 128 subset B prefix "{B"
        let payload_len = trimmed.len() + 2;
        self.buf
            .extend_from_slice(&[0x1D, 0x6B, 0x49, payload_len as u8, b'{', b'B']);
        self.buf.extend_from_slice(trimmed.as_bytes());
        self.buf.push(0x0A);
        Ok(self)
    }

    /// GS V — Paper cutting command with safe `None` fallback for printers without cutter.
    pub fn cut(&mut self, mode: CutMode) -> &mut Self {
        match mode {
            CutMode::None => {}
            CutMode::Partial => {
                // GS V 66 0 — Feed to cut position and partial cut
                self.buf.extend_from_slice(&[0x1D, 0x56, 0x42, 0x00]);
            }
            CutMode::Full => {
                // GS V 65 0 — Feed to cut position and full cut
                self.buf.extend_from_slice(&[0x1D, 0x56, 0x41, 0x00]);
            }
        }
        self
    }

    /// ESC p m t1 t2 — Open cash drawer (pin 2, 100ms on / 500ms off).
    /// Only invoked when explicitly enabled in printer settings.
    pub fn open_cash_drawer(&mut self) -> &mut Self {
        self.buf
            .extend_from_slice(&[0x1B, 0x70, 0x00, 0x32, 0xFA]);
        self
    }

    pub fn build(self) -> Vec<u8> {
        self.buf
    }
}

/// Build a complete multi-copy ESC/POS raster receipt payload ready for Windows RAW spooler.
#[allow(clippy::too_many_arguments)]
pub fn encode_raster_receipt_job(
    width_bytes: u16,
    height_px: u32,
    raster_data: &[u8],
    copies: u8,
    density: PrintDensity,
    cut_mode: CutMode,
    feed_lines_before_cut: u8,
    open_cash_drawer: bool,
    native_qr_payload: Option<&str>,
) -> Result<Vec<u8>, String> {
    let safe_copies = copies.clamp(1, 5);
    let mut enc = EscPosEncoder::with_capacity(raster_data.len().saturating_mul(safe_copies as usize) + 256);
    enc.init();
    enc.apply_density(density);

    for copy_idx in 0..safe_copies {
        if copy_idx > 0 {
            enc.init();
            enc.apply_density(density);
        }
        enc.align(TextAlign::Center);
        enc.raster_bitmap(width_bytes, height_px, raster_data)?;
        if let Some(qr) = native_qr_payload {
            if !qr.trim().is_empty() {
                enc.feed_lines(1);
                enc.qr_code(qr, 5)?;
            }
        }
        enc.feed_lines(feed_lines_before_cut.clamp(1, 12));
        enc.cut(cut_mode);
    }

    if open_cash_drawer {
        enc.open_cash_drawer();
    }

    Ok(enc.build())
}

/// Decode standard Base64 without adding an extra crate dependency.
pub fn decode_base64_strict(input: &str) -> Result<Vec<u8>, String> {
    let cleaned: Vec<u8> = input
        .bytes()
        .filter(|b| !matches!(b, b' ' | b'\n' | b'\r' | b'\t'))
        .collect();
    if cleaned.is_empty() {
        return Err("Empty base64 raster payload".to_string());
    }
    if cleaned.len() % 4 != 0 {
        return Err("Invalid base64 payload length".to_string());
    }

    fn val(b: u8) -> Result<u8, String> {
        match b {
            b'A'..=b'Z' => Ok(b - b'A'),
            b'a'..=b'z' => Ok(b - b'a' + 26),
            b'0'..=b'9' => Ok(b - b'0' + 52),
            b'+' => Ok(62),
            b'/' => Ok(63),
            _ => Err(format!("Invalid base64 byte: 0x{b:02X}")),
        }
    }

    let mut out = Vec::with_capacity((cleaned.len() / 4) * 3);
    for chunk in cleaned.chunks_exact(4) {
        let a = val(chunk[0])?;
        let b = val(chunk[1])?;
        let pad_c = chunk[2] == b'=';
        let pad_d = chunk[3] == b'=';
        if pad_c && !pad_d {
            return Err("Invalid base64 padding".to_string());
        }
        let c = if pad_c { 0 } else { val(chunk[2])? };
        let d = if pad_d { 0 } else { val(chunk[3])? };

        out.push((a << 2) | (b >> 4));
        if !pad_c {
            out.push(((b & 0x0F) << 4) | (c >> 2));
        }
        if !pad_d {
            out.push(((c & 0x03) << 6) | d);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_init_and_cut_fallback() {
        let mut enc = EscPosEncoder::new();
        enc.init().cut(CutMode::None);
        assert_eq!(enc.build(), vec![0x1B, 0x40]);

        let mut enc2 = EscPosEncoder::new();
        enc2.init().cut(CutMode::Partial);
        assert_eq!(enc2.build(), vec![0x1B, 0x40, 0x1D, 0x56, 0x42, 0x00]);

        let mut enc3 = EscPosEncoder::new();
        enc3.init().cut(CutMode::Full);
        assert_eq!(enc3.build(), vec![0x1B, 0x40, 0x1D, 0x56, 0x41, 0x00]);
    }

    #[test]
    fn chunks_tall_raster_into_255_row_bands() {
        let width_bytes = 72u16; // 80mm = 576 dots
        let height_px = 300u32;
        let data = vec![0xAAu8; width_bytes as usize * height_px as usize];
        let mut enc = EscPosEncoder::new();
        enc.raster_bitmap(width_bytes, height_px, &data).unwrap();
        let bytes = enc.build();

        // Band 1: 255 rows + 8-byte header
        // Band 2: 45 rows + 8-byte header
        let expected_len = 8 + (72 * 255) + 8 + (72 * 45);
        assert_eq!(bytes.len(), expected_len);
        assert_eq!(&bytes[0..8], &[0x1D, 0x76, 0x30, 0x00, 72, 0, 255, 0]);
        let band2 = 8 + 72 * 255;
        assert_eq!(&bytes[band2..band2 + 8], &[0x1D, 0x76, 0x30, 0x00, 72, 0, 45, 0]);
    }

    #[test]
    fn drawer_command_only_emitted_when_requested() {
        let data = vec![0u8; 72 * 4];
        let no_drawer = encode_raster_receipt_job(
            72, 4, &data, 1, PrintDensity::Normal, CutMode::None, 2, false, None,
        )
        .unwrap();
        assert!(!no_drawer.windows(5).any(|w| w == [0x1B, 0x70, 0x00, 0x32, 0xFA]));

        let with_drawer = encode_raster_receipt_job(
            72, 4, &data, 1, PrintDensity::Normal, CutMode::None, 2, true, None,
        )
        .unwrap();
        assert!(with_drawer.ends_with(&[0x1B, 0x70, 0x00, 0x32, 0xFA]));
    }

    #[test]
    fn base64_decoder_roundtrips_and_rejects_bad_input() {
        let decoded = decode_base64_strict("AAEC/w==").unwrap();
        assert_eq!(decoded, vec![0x00, 0x01, 0x02, 0xFF]);
        assert!(decode_base64_strict("!!!").is_err());
        assert!(decode_base64_strict("").is_err());
    }

    #[test]
    fn rejects_mismatched_raster_length() {
        let mut enc = EscPosEncoder::new();
        assert!(enc.raster_bitmap(72, 10, &[0u8; 10]).is_err());
    }

    #[test]
    fn encodes_qr_and_code128() {
        let mut enc = EscPosEncoder::new();
        enc.qr_code("TOM-INV:RCP-2026-00001", 5).unwrap();
        enc.barcode_code128("RCP-2026-00001", 60).unwrap();
        let bytes = enc.build();
        assert!(bytes.windows(3).any(|w| w == [0x1D, 0x28, 0x6B]));
        assert!(bytes.windows(3).any(|w| w == [0x1D, 0x6B, 0x49]));
    }
}
