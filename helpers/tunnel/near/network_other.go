//go:build !darwin

package near

import "errors"

// Networks is only known to macOS so far.
func Networks() ([]Network, error) { return nil, errors.New("this is no Mac") }
