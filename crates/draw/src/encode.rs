//! The drawing as a file that every browser shows.

use std::collections::HashSet;

use objc2_core_foundation::{CFDictionary, CFMutableData, CFNumber, CFString, CFType};
use objc2_core_graphics::{CGDataProvider, CGImage, CGImageAlphaInfo, CGImageByteOrderInfo};
use objc2_image_io::{CGImageDestination, kCGImageDestinationLossyCompressionQuality};

use crate::No;

/// Slides and texts have few colors, a photograph has more than this in a small part of itself.
const FEW: usize = 6_000;
const LOOKED_AT: usize = 60_000;

/// PNG keeps letters sharp. Of a photograph it would be ten times as large as JPEG, and a phone would wait for it.
pub fn encoded(image: &CGImage) -> Result<Vec<u8>, No> {
    let kind = if is_photograph(image) { "public.jpeg" } else { "public.png" };
    let file = CFMutableData::new(None, 0).ok_or(No::TooMuch)?;
    // SAFETY: only what stands in the options could be of a wrong kind, and there are none.
    let to = unsafe { CGImageDestination::with_data(&file, &CFString::from_static_str(kind), 1, None) };
    let to = to.ok_or(No::Broken)?;
    let quality = CFNumber::new_f64(0.86);
    // SAFETY: a name that ImageIO has given, and it stays for as long as this program.
    let how = unsafe {
        CFDictionary::<CFString, CFType>::from_slices(
            &[kCGImageDestinationLossyCompressionQuality],
            &[quality.as_ref()],
        )
    };
    // SAFETY: under that name ImageIO wants a number, and it gets one.
    unsafe { to.add_image(image, Some(how.as_opaque())) };
    // SAFETY: it was made for one picture and has it, and this is done once.
    if unsafe { to.finalize() } { Ok(file.to_vec()) } else { Err(No::Broken) }
}

/// JPEG knows no transparent places, and what has few colors is better off without it.
fn is_photograph(image: &CGImage) -> bool {
    let image = Some(image);
    let alpha = CGImage::alpha_info(image);
    let has_no_alpha = [CGImageAlphaInfo::None, CGImageAlphaInfo::NoneSkipFirst, CGImageAlphaInfo::NoneSkipLast];
    let is_solid = has_no_alpha.contains(&alpha);
    if CGImage::bits_per_pixel(image) != 32 {
        return is_solid;
    }
    let Some(bytes) = CGDataProvider::data(CGImage::data_provider(image).as_deref()) else { return is_solid };
    // SAFETY: nobody else has this copy, so nobody changes it.
    let bytes = unsafe { bytes.as_bytes_unchecked() };
    // The first of the four or the last, and on this Mac the last byte of a number may come first.
    let is_first = [CGImageAlphaInfo::First, CGImageAlphaInfo::PremultipliedFirst].contains(&alpha);
    let is_turned = CGImage::byte_order_info(image) == CGImageByteOrderInfo::Order32Little;
    let place = if is_first == is_turned { 3 } else { 0 };
    let step = (bytes.len() / 4 / LOOKED_AT).max(1);
    let seen = || bytes.as_chunks::<4>().0.iter().step_by(step);
    if !is_solid && seen().any(|pixel| pixel[place] < 255) {
        return false;
    }
    // Without the last bits, or every soft edge of a letter would count as a color of its own.
    let mut colors = HashSet::new();
    seen()
        .any(|pixel| colors.insert([pixel[0] >> 2, pixel[1] >> 2, pixel[2] >> 2, pixel[3] >> 2]) && colors.len() > FEW)
}
