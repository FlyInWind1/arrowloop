//go:build !windows

package verify

// inCloud reports whether a local file's content is still with a cloud
// service, which only Windows tells of a file.
func inCloud(string) bool { return false }
