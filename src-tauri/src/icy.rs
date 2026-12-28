//! Shoutcast/Icecast "ICY" in-band metadata handling.
//!
//! When a client sends `Icy-MetaData: 1`, the server interleaves a metadata block
//! every `metaint` bytes of audio: one length byte (x16), then that many bytes of
//! text like `StreamTitle='Artist - Song';`. We strip those blocks so the audio
//! player sees a clean stream, and surface the title for the "now playing" display.

#[derive(Debug)]
enum State {
    Audio(usize),
    Len,
    Meta { len: usize, buf: Vec<u8> },
}

#[derive(Debug)]
pub struct IcyStripper {
    metaint: usize,
    state: State,
}

impl IcyStripper {
    pub fn new(metaint: usize) -> Self {
        IcyStripper { metaint, state: State::Audio(metaint) }
    }

    /// Feed raw bytes; clean audio is appended to `out`. Returns the newest title completed in this chunk, if any.
    pub fn feed(&mut self, mut input: &[u8], out: &mut Vec<u8>) -> Option<String> {
        let mut title = None;
        while !input.is_empty() {
            match &mut self.state {
                State::Audio(left) => {
                    let n = (*left).min(input.len());
                    out.extend_from_slice(&input[..n]);
                    input = &input[n..];
                    *left -= n;
                    if *left == 0 {
                        self.state = State::Len;
                    }
                }
                State::Len => {
                    let len = input[0] as usize * 16;
                    input = &input[1..];
                    self.state = if len == 0 {
                        State::Audio(self.metaint)
                    } else {
                        State::Meta { len, buf: Vec::with_capacity(len) }
                    };
                }
                State::Meta { len, buf } => {
                    let n = (*len - buf.len()).min(input.len());
                    buf.extend_from_slice(&input[..n]);
                    input = &input[n..];
                    if buf.len() == *len {
                        if let Some(t) = parse_title(buf) {
                            title = Some(t);
                        }
                        self.state = State::Audio(self.metaint);
                    }
                }
            }
        }
        title
    }
}

pub fn parse_title(raw: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(raw);
    let text = text.trim_end_matches('\0');
    let start = text.find("StreamTitle='")? + "StreamTitle='".len();
    let rest = &text[start..];
    let end = rest.find("';").unwrap_or(rest.len());
    let t = rest[..end].trim();
    if t.is_empty() {
        None
    } else {
        Some(t.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_stream(metaint: usize, chunks: &[(&[u8], Option<&str>)]) -> Vec<u8> {
        let mut v = Vec::new();
        for (audio, meta) in chunks {
            assert_eq!(audio.len(), metaint);
            v.extend_from_slice(audio);
            match meta {
                None => v.push(0),
                Some(m) => {
                    let body = format!("StreamTitle='{m}';");
                    let blocks = body.len().div_ceil(16);
                    v.push(blocks as u8);
                    let mut b = body.into_bytes();
                    b.resize(blocks * 16, 0);
                    v.extend_from_slice(&b);
                }
            }
        }
        v
    }

    #[test]
    fn strips_metadata_across_arbitrary_chunk_boundaries() {
        let a1 = [1u8; 8];
        let a2 = [2u8; 8];
        let a3 = [3u8; 8];
        let raw = build_stream(8, &[(&a1, Some("Daft Punk - Da Funk")), (&a2, None), (&a3, Some("Next - Song"))]);
        for chunk_size in [1, 3, 7, 16, 1000] {
            let mut s = IcyStripper::new(8);
            let mut out = Vec::new();
            let mut titles = vec![];
            for c in raw.chunks(chunk_size) {
                if let Some(t) = s.feed(c, &mut out) {
                    titles.push(t);
                }
            }
            let expected: Vec<u8> = [a1, a2, a3].concat();
            assert_eq!(out, expected, "chunk size {chunk_size}");
            assert_eq!(titles.last().map(String::as_str), Some("Next - Song"));
            if chunk_size <= 16 {
                assert_eq!(titles, vec!["Daft Punk - Da Funk", "Next - Song"]);
            }
        }
    }

    #[test]
    fn parse_title_handles_padding_and_empty() {
        assert_eq!(parse_title(b"StreamTitle='A - B';StreamUrl='';\0\0"), Some("A - B".into()));
        assert_eq!(parse_title(b"StreamTitle='';\0"), None);
        assert_eq!(parse_title(b"garbage"), None);
    }
}
