// the few Windows declarations this needs (built with clang for Windows, without any SDK)
#pragma once
#include "base.h"
#define IMP __declspec(dllimport)
typedef struct { u32 style; P proc; i32 a, b; P inst, icon, cursor, brush; const char *menu, *name; } WCA;
typedef struct { u32 code, flags; P next, addr; u32 n; u64 info[15]; } EXR;
typedef struct { EXR *rec; P ctx; } EXP;
IMP P GetModuleHandleA(const char*); IMP P GetProcAddress(P, const char*); IMP i32 GetModuleHandleExA(u32, P, P*); IMP u32 GetModuleFileNameA(P, char*, u32);
IMP u32 GetCurrentProcessId(void); IMP i32 QueryPerformanceCounter(i64*); IMP i32 QueryPerformanceFrequency(i64*);
IMP P GetProcessHeap(void); IMP P HeapAlloc(P, u32, usize); IMP i32 HeapFree(P, u32, P);
IMP P CreateFileMappingA(P, P, u32, u32, u32, const char*); IMP P MapViewOfFile(P, u32, u32, u32, usize);
IMP P OpenProcess(u32, i32, u32); IMP u32 WaitForSingleObject(P, u32); IMP i32 CloseHandle(P);
IMP P CreateFileA(const char*, u32, u32, P, u32, u32, P); IMP i32 WriteFile(P, const void*, u32, u32*, P); IMP u32 GetEnvironmentVariableA(const char*, char*, u32);
IMP u16 RegisterClassA(const WCA*); IMP P CreateWindowExA(u32, const char*, const char*, u32, i32, i32, i32, i32, P, P, P, P);
IMP P GetForegroundWindow(void); IMP P GetFocus(void); IMP P SetFocus(P); IMP i64 DefWindowProcA(P, u32, u64, i64); IMP i32 PostMessageA(P, u32, u64, i64); IMP i32 GetWindowRect(P, P); IMP i16 GetAsyncKeyState(i32); IMP P MonitorFromRect(P, u32); IMP i32 SetWindowPos(P, P, i32, i32, i32, i32, u32);
IMP u64 SetTimer(P, u64, u32, P); IMP i32 KillTimer(P, u64); IMP i32 wsprintfA(char*, const char*, ...);
