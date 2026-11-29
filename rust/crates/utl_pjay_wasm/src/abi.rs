// Copyright 2026 the Veni4Vade authors
// SPDX-License-Identifier: Apache-2.0
//
// Derived from crates/a19-core/src/abi.rs of Veni4Vade (Apache-2.0): the raw C ABI without
// wasm-bindgen, one input buffer, one output buffer and a wipe. Modified for utl-hybrid-ai-shield:
// the avatar, veil and route exports are removed, the buffers are `UnsafeCell` (no `static mut`),
// and the answer format and error codes follow this project's design.
//! Raw C ABI. JavaScript writes UTF-8 into the input buffer (`pjay_in_ptr`), calls an export with
//! the length, reads the answer from `pjay_out_ptr` (length = return value, or a negative error
//! code) and calls `pjay_wipe`.
#![allow(unsafe_code)]
use crate::logic::{self, MAX_IN, OUT_CAP};
use core::cell::UnsafeCell;

struct Buf<const N: usize>(UnsafeCell<[u8; N]>);

// SAFETY: the module runs on one thread (wasm32-unknown-unknown without atomics); native tests
// serialize access with `TEST_LOCK`.
unsafe impl<const N: usize> Sync for Buf<N> {}

static IN: Buf<MAX_IN> = Buf(UnsafeCell::new([0; MAX_IN]));
static OUT: Buf<OUT_CAP> = Buf(UnsafeCell::new([0; OUT_CAP]));

#[unsafe(no_mangle)]
pub extern "C" fn pjay_in_ptr() -> *mut u8 {
    IN.0.get().cast::<u8>()
}

#[unsafe(no_mangle)]
pub extern "C" fn pjay_out_ptr() -> *const u8 {
    OUT.0.get().cast::<u8>().cast_const()
}

#[unsafe(no_mangle)]
pub extern "C" fn pjay_in_cap() -> u32 {
    MAX_IN as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn pjay_out_cap() -> u32 {
    OUT_CAP as u32
}

fn input(len: u32) -> Result<&'static [u8], i32> {
    let len = usize::try_from(len).map_err(|_| logic::E_TOO_LONG)?;
    if len > MAX_IN {
        return Err(logic::E_TOO_LONG);
    }
    // SAFETY: `len <= MAX_IN`, the buffer is static and only this thread touches it; the slice is
    // used before the next call can modify the buffer.
    Ok(unsafe { core::slice::from_raw_parts(IN.0.get().cast::<u8>().cast_const(), len) })
}

/// Zero the output, then copy `data` into it. Returns its length or `E_OUT_OVERFLOW`.
fn answer(data: &[u8]) -> i32 {
    if data.len() > OUT_CAP {
        return logic::E_OUT_OVERFLOW;
    }
    // SAFETY: `data.len() <= OUT_CAP`, the destination is the static output buffer, and `data` is
    // heap memory that does not overlap it.
    unsafe { core::ptr::copy_nonoverlapping(data.as_ptr(), OUT.0.get().cast::<u8>(), data.len()) };
    i32::try_from(data.len()).unwrap_or(logic::E_OUT_OVERFLOW)
}

fn finish(r: Result<Vec<u8>, i32>) -> i32 {
    match r {
        Ok(v) => answer(&v),
        Err(code) => {
            wipe_out();
            code
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn pjay_langs() -> i32 {
    answer(&logic::langs())
}

#[unsafe(no_mangle)]
pub extern "C" fn pjay_to_pjay(lang: u32, in_len: u32) -> i32 {
    finish(input(in_len).and_then(|i| logic::run_to_pjay(lang, i)))
}

#[unsafe(no_mangle)]
pub extern "C" fn pjay_from_pjay(lang: u32, in_len: u32) -> i32 {
    finish(input(in_len).and_then(|i| logic::run_from_pjay(lang, i)))
}

fn wipe_out() {
    for i in 0..OUT_CAP {
        // SAFETY: `i < OUT_CAP`; volatile so the stores are not optimized away.
        unsafe { core::ptr::write_volatile(OUT.0.get().cast::<u8>().add(i), 0) };
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn pjay_wipe() {
    for i in 0..MAX_IN {
        // SAFETY: `i < MAX_IN`; volatile so the stores are not optimized away.
        unsafe { core::ptr::write_volatile(IN.0.get().cast::<u8>().add(i), 0) };
    }
    wipe_out();
    core::sync::atomic::compiler_fence(core::sync::atomic::Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    static TEST_LOCK: Mutex<()> = Mutex::new(());

    fn call(text: &[u8], f: impl FnOnce(u32) -> i32) -> (i32, Vec<u8>) {
        // SAFETY: tests hold TEST_LOCK; the input is shorter than MAX_IN or the call rejects it.
        unsafe { core::ptr::copy_nonoverlapping(text.as_ptr(), pjay_in_ptr(), text.len().min(MAX_IN)) };
        let n = f(u32::try_from(text.len()).unwrap_or(u32::MAX));
        let out = if n > 0 {
            // SAFETY: n <= OUT_CAP was checked by `answer`.
            unsafe { core::slice::from_raw_parts(pjay_out_ptr(), n as usize) }.to_vec()
        } else {
            Vec::new()
        };
        pjay_wipe();
        (n, out)
    }

    #[test]
    fn abi_round_trip_and_wipe() {
        let _g = TEST_LOCK.lock().unwrap();
        let (n, out) = call(b"PHABCDEFGH", |l| pjay_to_pjay(1, l));
        assert!(n > 0);
        assert!(out.windows(10).any(|w| w == b"PHABCDEFGH"));
        // SAFETY: TEST_LOCK held; both buffers are static.
        let (a, b) = unsafe { (core::slice::from_raw_parts(pjay_in_ptr(), 16), core::slice::from_raw_parts(pjay_out_ptr(), 16)) };
        assert!(a.iter().all(|x| *x == 0) && b.iter().all(|x| *x == 0), "buffers are zero after wipe");
    }

    #[test]
    fn abi_error_codes_and_zeroed_output() {
        let _g = TEST_LOCK.lock().unwrap();
        assert_eq!(call(b"x", |l| pjay_to_pjay(9, l)).0, logic::E_BAD_LANG);
        assert_eq!(call(b"x", |_| pjay_to_pjay(0, MAX_IN as u32 + 1)).0, logic::E_TOO_LONG);
        assert_eq!(call(b"a\x1fb", |l| pjay_to_pjay(0, l)).0, logic::E_CONTROL_CHAR);
        assert_eq!(call(b"", |_| pjay_langs()).1, b"cs\x1fen");
    }
}
