mod html;
mod library;
mod metadata;
mod navigation;
mod source_session;
mod text;
mod xml;

use std::{cell::RefCell, str};

const MAX_DOCUMENT: usize = 8 * 1024 * 1024;
const MAX_BASE: usize = 4096;
const MAX_RESULT: usize = 1024 * 1024;

thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn abi_version() -> u32 {
    5
}

#[no_mangle]
pub extern "C" fn source_body_limit() -> usize {
    MAX_DOCUMENT
}

#[no_mangle]
pub extern "C" fn prepare_input(length: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|input| {
        if length > MAX_BASE + MAX_DOCUMENT {
            return std::ptr::null_mut();
        }
        input.resize(length, 0);
        input.as_mut_ptr()
    })
}

/// Input is the base URL followed by UTF-8 document bytes. Output is JSON.
#[no_mangle]
pub extern "C" fn parse_document(operation: u32, base_length: usize) -> usize {
    let input = INPUT.with_borrow_mut(std::mem::take);
    let result = (|| {
        if base_length > MAX_BASE || base_length > input.len() {
            return None;
        }
        let (base, document) = input.split_at(base_length);
        if document.len() > MAX_DOCUMENT {
            return None;
        }
        let document = str::from_utf8(document).ok()?;
        let result = match operation {
            0 => serde_json::to_vec(&html::discover(document, str::from_utf8(base).ok()?)),
            1 => serde_json::to_vec(&xml::open_search(document)),
            2 => serde_json::to_vec(&html::channel(document)),
            3 => serde_json::to_vec(&xml::youtube_feed(document)),
            4 => serde_json::to_vec(&navigation::route(document)),
            5 => serde_json::to_vec(&navigation::plan(serde_json::from_str(document).ok()?)),
            6 => serde_json::to_vec(&navigation::search_queries(
                serde_json::from_str(document).ok()?,
            )),
            7 => serde_json::to_vec(&source_session::response(
                serde_json::from_str(document).ok()?,
            )),
            8 => serde_json::to_vec(&source_session::partition(
                serde_json::from_str(document).ok()?,
            )),
            9 => serde_json::to_vec(&source_session::signed_in(
                serde_json::from_str(document).ok()?,
            )),
            10 => serde_json::to_vec(&metadata::cards(serde_json::from_str(document).ok()?)),
            11 => serde_json::to_vec(&metadata::details(serde_json::from_str(document).ok()?)),
            12 => serde_json::to_vec(&metadata::search(serde_json::from_str(document).ok()?)),
            13 => serde_json::to_vec(&metadata::forecast(serde_json::from_str(document).ok()?)),
            14 => serde_json::to_vec(&text::videos(serde_json::from_str(document).ok()?)),
            15 => serde_json::to_vec(&text::comment(serde_json::from_str(document).ok()?)),
            16 => serde_json::to_vec(&text::thread(serde_json::from_str(document).ok()?)),
            17 => serde_json::to_vec(&text::local_file(document)),
            18 => serde_json::to_vec(&library::reconcile(serde_json::from_str(document).ok()?)),
            19 => serde_json::to_vec(&library::plan(serde_json::from_str(document).ok()?)),
            _ => return None,
        };
        result.ok().filter(|bytes| bytes.len() <= MAX_RESULT)
    })();
    OUTPUT.with_borrow_mut(|output| {
        *output = result.unwrap_or_default();
        output.len()
    })
}

#[no_mangle]
pub extern "C" fn output_ptr() -> *const u8 {
    OUTPUT.with_borrow(|output| output.as_ptr())
}

fn valid_id(value: &str, size: usize) -> bool {
    value.len() == size
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}
