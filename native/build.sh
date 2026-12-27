#!/bin/sh
# builds ../plugin/kfview.dll. Needs only clang and lld (any system): no SDK, no Qt, no runtime library
set -e
cd "$(dirname "$0")"; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
for d in kernel32 user32 ntdll; do llvm-dlltool -m i386:x86-64 -d $d.def -l "$T/$d.lib"; done
clang --target=x86_64-pc-windows-msvc -O2 -ffreestanding -fno-builtin -fms-extensions -mno-stack-arg-probe -Wall -Wno-unused-function -Wno-unused-variable -Wno-language-extension-token -c win.c -o "$T/kfview.obj"
lld-link /dll /nodefaultlib /entry:DllMain /Brepro /out:"${1:-../plugin/kfview.dll}" /implib:"$T/x.lib" "$T/kfview.obj" "$T/kernel32.lib" "$T/user32.lib" "$T/ntdll.lib"
