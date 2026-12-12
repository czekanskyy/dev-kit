#!/usr/bin/env bash
# Workspace for the rust no-trigger eval: a Go command-line tool, no Rust in it.
set -euo pipefail
cat > go.mod <<'MOD'
module example.com/todo

go 1.22
MOD
cat > main.go <<'GO'
package main

import (
	"fmt"
	"os"
)

const version = "1.4.0"

func main() {
	if len(os.Args) < 2 {
		fmt.Println("usage: todo <add|list> [text]")
		os.Exit(2)
	}
	switch os.Args[1] {
	case "add":
		fmt.Println("added:", os.Args[2:])
	case "list":
		fmt.Println("no items")
	default:
		fmt.Println("unknown command:", os.Args[1])
		os.Exit(2)
	}
}
GO
