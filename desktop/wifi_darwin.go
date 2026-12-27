package main

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework AppKit -framework CoreLocation -framework CoreWLAN
#import <AppKit/AppKit.h>
#import <CoreLocation/CoreLocation.h>
#import <CoreWLAN/CoreWLAN.h>
#include <stdlib.h>
#include <string.h>

static CLLocationManager *location;

// wifiAdapter also makes the location manager, whose thread has to have a run
// loop, so it is called on the main thread.
static bool wifiAdapter(void) {
	@autoreleasepool {
		if (location == nil) {
			location = [[CLLocationManager alloc] init];
		}
		return [[CWWiFiClient sharedWiFiClient] interface] != nil;
	}
}

static bool locationAllowed(void) {
	return location.authorizationStatus == kCLAuthorizationStatusAuthorizedAlways;
}

// wifiName is the caller's to free, and NULL off a wifi.
static char *wifiName(void) {
	@autoreleasepool {
		NSString *name = [[[CWWiFiClient sharedWiFiClient] interface] ssid];
		return name == nil ? NULL : strdup(name.UTF8String);
	}
}

// askForLocation shows the system's question, which macOS asks only once, and
// after that the settings page that holds the answer.
static void askForLocation(void) {
	dispatch_async(dispatch_get_main_queue(), ^{
		if (location.authorizationStatus == kCLAuthorizationStatusNotDetermined) {
			[location requestWhenInUseAuthorization];
			return;
		}
		[[NSWorkspace sharedWorkspace] openURL:[NSURL URLWithString:@"x-apple.systempreferences:com.apple.preference.security?Privacy_LocationServices"]];
	});
}
*/
import "C"

import (
	"unsafe"

	"github.com/junkerderprovinz/arrowloop/internal/wifi"
)

type macWifi struct{}

// systemWifi reads this Mac's wifi, or is nil on one without an adapter. It is
// called on the main thread.
func systemWifi() wifi.Reader {
	if !C.wifiAdapter() {
		return nil
	}
	return macWifi{}
}

func (macWifi) Read() (wifi.State, error) {
	if !C.locationAllowed() {
		return wifi.State{Denied: true}, nil
	}
	name := C.wifiName()
	if name == nil {
		return wifi.State{}, nil
	}
	defer C.free(unsafe.Pointer(name))
	return wifi.State{Name: C.GoString(name)}, nil
}

func (macWifi) Ask() error {
	C.askForLocation()
	return nil
}
