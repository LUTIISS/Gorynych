//! Puts the pieces that WebKit has printed onto sheets of paper, one after another, into one PDF.

use objc2_core_foundation::{CFData, CFMutableData, CFRetained, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    CGColor, CGContext, CGDataConsumer, CGDataProvider, CGPDFContextClose, CGPDFContextCreate, CGPDFDocument,
};
use serde::Deserialize;

/// A piece of the page of the web, and where it stands on its sheet. In points.
#[derive(Clone, Copy, Deserialize)]
pub struct Sheet {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// From the upper edge of the paper.
    down: f64,
    tall: f64,
}

pub struct Paper {
    context: CFRetained<CGContext>,
    written: CFRetained<CFMutableData>,
}

impl Paper {
    pub fn new() -> Option<Self> {
        let written = CFMutableData::new(None, 0)?;
        let consumer = CGDataConsumer::with_cf_data(Some(&written))?;
        // SAFETY: without a size every page brings its own, and there is nothing more to say about the file.
        let context = unsafe { CGPDFContextCreate(Some(&consumer), std::ptr::null(), None) }?;
        Some(Self { context, written })
    }

    /// `piece`: a PDF with one page.
    pub fn add(&self, sheet: &Sheet, piece: &[u8]) -> Option<()> {
        let data = CFData::from_bytes(piece);
        let provider = CGDataProvider::with_cf_data(Some(&data))?;
        let piece = CGPDFDocument::with_provider(Some(&provider))?;
        let page = CGPDFDocument::page(Some(&piece), 1)?;
        let whole = CGRect::new(CGPoint::ZERO, CGSize::new(sheet.width, sheet.tall));
        let own = CGRect::new(
            CGPoint::new(0.0, sheet.tall - sheet.down - sheet.height),
            CGSize::new(sheet.width, sheet.height),
        );
        let context = Some(&*self.context);
        // SAFETY: the size outlives the call.
        unsafe { CGContext::begin_page(context, &whole) };
        let white = CGColor::new_generic_rgb(1.0, 1.0, 1.0, 1.0);
        CGContext::set_fill_color_with_color(context, Some(&white));
        CGContext::fill_rect(context, whole);
        CGContext::clip_to_rect(context, own);
        CGContext::translate_ctm(context, own.origin.x, own.origin.y);
        CGContext::draw_pdf_page(context, Some(&page));
        CGContext::end_page(context);
        Some(())
    }

    pub fn finish(self) -> Vec<u8> {
        CGPDFContextClose(Some(&self.context));
        // SAFETY: the file is finished, so nobody writes into it any more.
        unsafe { self.written.as_bytes_unchecked() }.to_vec()
    }
}
