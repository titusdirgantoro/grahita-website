package datareset

import (
	"crypto/rand"
	"crypto/sha256"
	"strings"
)

const codeAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"

func newCode() (string, error) {
	var chars [12]byte
	if _, err := rand.Read(chars[:]); err != nil {
		return "", err
	}
	for i, b := range chars {
		chars[i] = codeAlphabet[b&31]
	}
	return string(chars[:4]) + "-" + string(chars[4:8]) + "-" + string(chars[8:]), nil
}

func hashCode(code string) [sha256.Size]byte {
	return sha256.Sum256([]byte(normalizeCode(code)))
}

func normalizeCode(code string) string {
	return strings.ReplaceAll(strings.ToUpper(strings.TrimSpace(code)), "-", "")
}
