use std::ptr::null_mut;

use objc2_core_foundation::{CFData, CFRetained, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    CGBitmapContextCreate, CGBitmapContextCreateImage, CGColorSpace, CGContext, CGDataProvider, CGImageAlphaInfo,
    CGInterpolationQuality, CGPDFBox, CGPDFDocument, CGPDFPage, kCGColorSpaceSRGB,
};

use crate::No;
use crate::encode::encoded;

/// Nobody leafs through more than this, and each of them has to be asked for its size.
const MOST_PAGES: usize = 2000;
/// A page can say that it is a mile long. More pixels than this are drawn of none.
const MOST_PIXELS: f64 = 32_000_000.0;
const LONGEST: f64 = 12_000.0;

fn open(bytes: &'static [u8]) -> Result<CFRetained<CGPDFDocument>, No> {
    let provider = CGDataProvider::with_cf_data(Some(&CFData::from_static_bytes(bytes)));
    let document = CGPDFDocument::with_provider(provider.as_deref()).ok_or(No::Broken)?;
    // Most of those that say they are locked open without any password.
    if !CGPDFDocument::is_unlocked(Some(&document)) {
        return Err(No::Locked);
    }
    match CGPDFDocument::number_of_pages(Some(&document)) {
        0 => Err(No::Broken),
        pages if pages > MOST_PAGES => Err(No::TooMuch),
        _ => Ok(document),
    }
}

/// As a person sees it: turned, when the page says so. In points.
fn size(page: &CGPDFPage) -> CGSize {
    let CGSize { width, height } = CGPDFPage::box_rect(Some(page), CGPDFBox::CropBox).size;
    let is_turned = CGPDFPage::rotation_angle(Some(page)).rem_euclid(180) == 90;
    let (width, height) = if is_turned { (height, width) } else { (width, height) };
    // One that says nothing about its size, or something impossible, is a sheet of paper.
    let is_real = |side: f64| side.is_finite() && side >= 1.0;
    if is_real(width) && is_real(height) { CGSize { width, height } } else { CGSize { width: 595.0, height: 842.0 } }
}

pub fn facts(bytes: &'static [u8]) -> Result<Vec<u8>, No> {
    let document = open(bytes)?;
    let pages = CGPDFDocument::number_of_pages(Some(&document));
    let sizes = (1..=pages).map(|number| {
        let page = CGPDFDocument::page(Some(&document), number);
        let CGSize { width, height } = page.map_or(CGSize { width: 595.0, height: 842.0 }, |page| size(&page));
        format!("[{},{}]", width.round(), height.round())
    });
    Ok(format!("{{\"sizes\":[{}]}}", sizes.collect::<Vec<_>>().join(",")).into_bytes())
}

pub fn page(bytes: &'static [u8], number: usize, width: usize) -> Result<Vec<u8>, No> {
    let document = open(bytes)?;
    let page = CGPDFDocument::page(Some(&document), number).ok_or(No::Unknown)?;
    let whole = size(&page);
    let mut scale = width as f64 / whole.width;
    scale = scale.min(LONGEST / whole.width.max(whole.height));
    scale = scale.min((MOST_PIXELS / (whole.width * whole.height)).sqrt());
    let side = |points: f64| ((points * scale).round() as usize).max(1);
    let (across, down) = (side(whole.width), side(whole.height));

    // SAFETY: a name that CoreGraphics has given, and it stays for as long as this program.
    let colors = CGColorSpace::with_name(Some(unsafe { kCGColorSpaceSRGB })).ok_or(No::Broken)?;
    // SAFETY: with no memory given CoreGraphics takes and keeps its own.
    let paper = unsafe {
        CGBitmapContextCreate(null_mut(), across, down, 8, 0, Some(&colors), CGImageAlphaInfo::NoneSkipLast.0)
    };
    let paper = paper.ok_or(No::TooMuch)?;
    let paper = Some(&*paper);
    CGContext::set_rgb_fill_color(paper, 1.0, 1.0, 1.0, 1.0);
    let zero = CGPoint { x: 0.0, y: 0.0 };
    CGContext::fill_rect(paper, CGRect { origin: zero, size: CGSize { width: across as f64, height: down as f64 } });
    CGContext::set_interpolation_quality(paper, CGInterpolationQuality::High);
    // The way a page is laid into a frame never makes it larger than it is, so the frame is as large as the page and the
    // paper is stretched.
    CGContext::scale_ctm(paper, across as f64 / whole.width, down as f64 / whole.height);
    let into = CGRect { origin: zero, size: whole };
    CGContext::concat_ctm(paper, CGPDFPage::drawing_transform(Some(&page), CGPDFBox::CropBox, into, 0, true));
    CGContext::draw_pdf_page(paper, Some(&page));
    let drawn = CGBitmapContextCreateImage(paper).ok_or(No::TooMuch)?;
    encoded(&drawn)
}
