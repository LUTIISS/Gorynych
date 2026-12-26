// A display that is not there: 1280 x 800 points with four pixels in each, as on a MacBook. The Macs of GitHub have one without them, and on it
// every letter is made of squares. macOS makes such displays for its own needs and promises nothing about it (CGVirtualDisplay), so nothing but
// a film may be built on it. It lives as long as this program does.
//
// display WIDTH HEIGHT: says "ready" when it is the main one, or what went wrong, and ends then. With a USR1 the display that was there before
// shows the same as the new one, and with another one it stands beside it again.
// display WIDTH HEIGHT plain: without all that, gives the display that is there this size.
#import <AppKit/AppKit.h>

@interface Mode : NSObject  // CGVirtualDisplayMode
- (instancetype)initWithWidth:(unsigned int)width height:(unsigned int)height refreshRate:(double)rate;
@end
@interface Settings : NSObject  // CGVirtualDisplaySettings
@property(retain, nonatomic) NSArray *modes;
@property(nonatomic) unsigned int hiDPI;
@end
@interface Descriptor : NSObject  // CGVirtualDisplayDescriptor
@property(retain, nonatomic) dispatch_queue_t queue;
@property(retain, nonatomic) NSString *name;
@property(nonatomic) CGPoint whitePoint, redPrimary, greenPrimary, bluePrimary;
@property(nonatomic) unsigned int maxPixelsWide, maxPixelsHigh, vendorID, productID, serialNum;
@property(nonatomic) CGSize sizeInMillimeters;
@end
@interface Display : NSObject  // CGVirtualDisplay
@property(readonly, nonatomic) CGDirectDisplayID displayID;
- (instancetype)initWithDescriptor:(id)descriptor;
- (BOOL)applySettings:(id)settings;
@end

static int fail(NSString *why) {
    printf("no display: %s\n", why.UTF8String);
    return 1;
}

static id new(NSString *name) {
    return [NSClassFromString(name) alloc];
}

/// The mode with these points that has `scale` pixels for each of them on either side.
static CGDisplayModeRef find(CGDirectDisplayID display, size_t width, size_t height, size_t scale) {
    NSDictionary *all = @{(__bridge NSString *)kCGDisplayShowDuplicateLowResolutionModes : @YES};
    CFArrayRef modes = CGDisplayCopyAllDisplayModes(display, (__bridge CFDictionaryRef)all);
    CGDisplayModeRef found = NULL;
    for (CFIndex n = 0; modes && n < CFArrayGetCount(modes); n++) {
        CGDisplayModeRef mode = (CGDisplayModeRef)CFArrayGetValueAtIndex(modes, n);
        printf("mode %zu x %zu points, %zu x %zu pixels, %.0f Hz\n", CGDisplayModeGetWidth(mode), CGDisplayModeGetHeight(mode),
               CGDisplayModeGetPixelWidth(mode), CGDisplayModeGetPixelHeight(mode), CGDisplayModeGetRefreshRate(mode));
        BOOL fits = CGDisplayModeGetWidth(mode) == width && CGDisplayModeGetHeight(mode) == height;
        if (!found && fits && CGDisplayModeGetPixelWidth(mode) == scale * width) found = CGDisplayModeRetain(mode);
    }
    if (modes) CFRelease(modes);
    return found;
}

/// Where it stands: the main one is at nought, and whatever was there before at its right.
static BOOL take(CGDirectDisplayID display, CGDisplayModeRef mode, CGDirectDisplayID before) {
    CGDisplayConfigRef change;
    CGBeginDisplayConfiguration(&change);
    CGConfigureDisplayWithDisplayMode(change, display, mode, NULL);
    CGConfigureDisplayOrigin(change, display, 0, 0);
    if (before != display) CGConfigureDisplayOrigin(change, before, (int32_t)CGDisplayModeGetWidth(mode), 0);
    CGError went = CGCompleteDisplayConfiguration(change, kCGConfigureForSession);
    if (went != kCGErrorSuccess) return fail([NSString stringWithFormat:@"macOS says %d", went]), NO;
    [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:2]];
    CGDisplayModeRef now = CGDisplayCopyDisplayMode(display);
    if (!now) return fail(@"it has gone again"), NO;
    printf("ready: %u, main %u, %zu x %zu points, %zu x %zu pixels\n", display, CGMainDisplayID(), CGDisplayModeGetWidth(now),
           CGDisplayModeGetHeight(now), CGDisplayModeGetPixelWidth(now), CGDisplayModeGetPixelHeight(now));
    CGDisplayModeRelease(now);
    return YES;
}

int main(int count, char **words) {
    @autoreleasepool {
        setvbuf(stdout, NULL, _IOLBF, 0);
        if (count < 3) return fail(@"display WIDTH HEIGHT");
        size_t width = strtoul(words[1], NULL, 10), height = strtoul(words[2], NULL, 10);
        if (count > 3) {
            CGDisplayModeRef mode = find(CGMainDisplayID(), width, height, 1);
            return mode ? !take(CGMainDisplayID(), mode, CGMainDisplayID()) : fail(@"it has no such size");
        }
        if (!NSClassFromString(@"CGVirtualDisplay")) return fail(@"this macOS does not know how");

        Descriptor *looks = [new(@"CGVirtualDisplayDescriptor") init];
        looks.queue = dispatch_get_main_queue();
        looks.name = @"Stage";
        looks.maxPixelsWide = (unsigned)(2 * width);
        looks.maxPixelsHigh = (unsigned)(2 * height);
        looks.sizeInMillimeters = CGSizeMake(286, 179);
        looks.whitePoint = CGPointMake(0.3127, 0.3290);
        looks.redPrimary = CGPointMake(0.6400, 0.3300);
        looks.greenPrimary = CGPointMake(0.3000, 0.6000);
        looks.bluePrimary = CGPointMake(0.1500, 0.0600);
        looks.vendorID = 0x3456;
        looks.productID = 0x1234;
        looks.serialNum = 1;
        Display *display = [new(@"CGVirtualDisplay") initWithDescriptor:looks];
        if (!display) return fail(@"it was not made");

        Settings *settings = [new(@"CGVirtualDisplaySettings") init];
        settings.hiDPI = 1;
        settings.modes = @[
            [new(@"CGVirtualDisplayMode") initWithWidth:(unsigned)(2 * width) height:(unsigned)(2 * height) refreshRate:60],
            [new(@"CGVirtualDisplayMode") initWithWidth:(unsigned)width height:(unsigned)height refreshRate:60],
        ];
        if (![display applySettings:settings]) return fail(@"it does not take its settings");

        CGDirectDisplayID made = display.displayID, before = CGMainDisplayID();
        printf("made %u beside %u\n", made, before);
        CGDisplayModeRef mode = NULL;
        // macOS needs a moment until it has put it beside the others.
        for (int n = 0; n < 20 && !mode; n++) {
            [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.5]];
            mode = find(made, width, height, 2);
        }
        if (!mode) return fail(@"it has no mode with four pixels in a point");
        if (!take(made, mode, before)) return 1;
        signal(SIGUSR1, SIG_IGN);
        __block BOOL mirrors = NO;
        dispatch_source_t asked = dispatch_source_create(DISPATCH_SOURCE_TYPE_SIGNAL, SIGUSR1, 0, dispatch_get_main_queue());
        dispatch_source_set_event_handler(asked, ^{
            CGDisplayConfigRef change;
            CGBeginDisplayConfiguration(&change);
            CGConfigureDisplayMirrorOfDisplay(change, before, mirrors ? kCGNullDirectDisplay : made);
            if (mirrors) CGConfigureDisplayOrigin(change, before, (int32_t)width, 0);
            CGError went = CGCompleteDisplayConfiguration(change, kCGConfigureForSession);
            mirrors = went == kCGErrorSuccess ? !mirrors : mirrors;
            printf("mirrors: %d, macOS says %d, main %u\n", mirrors, went, CGMainDisplayID());
        });
        dispatch_resume(asked);
        [NSRunLoop.mainRunLoop run];
    }
    return 0;
}
