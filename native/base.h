// Keyframes+ (by vizion1y) - what every part of the DLL uses. Built with clang alone, without a Windows or a Qt SDK
#pragma once
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64;
typedef short i16; typedef int i32; typedef long long i64; typedef float f32; typedef double f64; typedef u64 usize;
typedef void *P;
#define NULL ((void *)0)
#define N(a) (sizeof(a) / sizeof *(a))
#define FOR(i, n) for (i32 i = 0; i < (i32)(n); i++)
typedef struct { i32 x, y; } PT;
typedef struct { i32 l, t, r, b; } RC;                      // QRect: r and b are the last pixel that belongs to it

void *memcpy(void *d, const void *s, usize n) { void *r = d; __asm__ volatile("rep movsb" : "+D"(d), "+S"(s), "+c"(n) :: "memory"); return r; }
void *memset(void *d, int v, usize n) { void *r = d; __asm__ volatile("rep stosb" : "+D"(d), "+c"(n) : "a"(v) : "memory"); return r; }
static i32 same(const char *a, const char *b) { while (*a && *a == *b) a++, b++; return *a == *b; }

// ---- what the system has to provide (win.c) ----
static P take(usize n);                                      // memory, all zero
static void give(P p);
static P symbol(i32 lib, const char *name);                  // an exported thing of one of Qt's libraries
static P whole_target(P f);                                  // where a function really is, if this is only a jump to it
static i64 ticks(void);                                      // microseconds
static void tell(i32 type, u32 a, u32 b, i32 x, i32 y, i32 more);      // an event for the panel's process
