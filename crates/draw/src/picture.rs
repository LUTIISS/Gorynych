use objc2_core_foundation::{CFBoolean, CFData, CFDictionary, CFNumber, CFRetained, CFString, CFType};
use objc2_image_io::{
    CGImageSource, kCGImagePropertyOrientation, kCGImagePropertyPixelHeight, kCGImagePropertyPixelWidth,
    kCGImageSourceCreateThumbnailFromImageAlways, kCGImageSourceCreateThumbnailWithTransform,
    kCGImageSourceShouldCacheImmediately, kCGImageSourceThumbnailMaxPixelSize,
};

use crate::No;
use crate::encode::encoded;

/// A photograph of the best cameras has 200 million pixels. What has more was made to break something.
const MOST_PIXELS: u64 = 250_000_000;

fn open(bytes: &'static [u8]) -> Result<CFRetained<CGImageSource>, No> {
    // SAFETY: only what stands in the options could be of a wrong kind, and there are none.
    let source = unsafe { CGImageSource::with_data(&CFData::from_static_bytes(bytes), None) }.ok_or(No::Broken)?;
    if frames(&source) == 0 { Err(No::Broken) } else { Ok(source) }
}

fn frames(source: &CGImageSource) -> usize {
    // SAFETY: it only looks into the file, which it holds.
    unsafe { source.count() }
}

/// The picture that is meant when a file has several.
fn first(source: &CGImageSource) -> usize {
    // SAFETY: as above.
    unsafe { source.primary_image_index() }
}

struct Extent {
    width: u64,
    height: u64,
}

/// Read from the beginning of the file, before anything of it is unpacked.
fn extent(source: &CGImageSource) -> Result<Extent, No> {
    // SAFETY: the number is one of its own, and there are no options.
    let facts = unsafe { source.properties_at_index(first(source), None) }.ok_or(No::Broken)?;
    // SAFETY: the names in a dictionary of ImageIO are strings, and what stands under them is looked at before it is used.
    let facts = unsafe { facts.cast_unchecked::<CFString, CFType>() };
    let number = |name: &CFString| -> Option<u64> {
        facts.get(name)?.downcast::<CFNumber>().ok()?.as_i64().and_then(|number| u64::try_from(number).ok())
    };
    let [width, height, turned] =
        // SAFETY: names that ImageIO has given, and they stay for as long as this program.
        unsafe { [kCGImagePropertyPixelWidth, kCGImagePropertyPixelHeight, kCGImagePropertyOrientation].map(number) };
    let (width, height) = (width.ok_or(No::Broken)?, height.ok_or(No::Broken)?);
    if width == 0 || height == 0 {
        return Err(No::Broken);
    }
    if width.saturating_mul(height) > MOST_PIXELS {
        return Err(No::TooMuch);
    }
    // From five on it lies on its side.
    let is_turned = turned.is_some_and(|turned| turned >= 5);
    Ok(if is_turned { Extent { width: height, height: width } } else { Extent { width, height } })
}

pub fn measure(bytes: &'static [u8]) -> Result<Vec<u8>, No> {
    let source = open(bytes)?;
    let Extent { width, height } = extent(&source)?;
    let frames = frames(&source);
    Ok(format!("{{\"width\":{width},\"height\":{height},\"frames\":{frames}}}").into_bytes())
}

pub fn draw(bytes: &'static [u8], most: usize) -> Result<Vec<u8>, No> {
    let source = open(bytes)?;
    let Extent { width, height } = extent(&source)?;
    // It would be made larger otherwise.
    let most = CFNumber::new_i64(most.min(width.max(height) as usize) as i64);
    let yes: &CFType = CFBoolean::new(true).as_ref();
    // SAFETY: names of ImageIO, as above.
    let how = unsafe {
        CFDictionary::<CFString, CFType>::from_slices(
            &[
                kCGImageSourceCreateThumbnailFromImageAlways,
                kCGImageSourceCreateThumbnailWithTransform,
                kCGImageSourceShouldCacheImmediately,
                kCGImageSourceThumbnailMaxPixelSize,
            ],
            &[yes, yes, yes, most.as_ref()],
        )
    };
    // SAFETY: the number is one of its own, and under each name stands what ImageIO wants there: three times yes or no, and a number.
    let drawn = unsafe { source.thumbnail_at_index(first(&source), Some(how.as_opaque())) }.ok_or(No::Broken)?;
    encoded(&drawn)
}
