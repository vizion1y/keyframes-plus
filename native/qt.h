// The functions of Qt 5.15 this uses, by the names they are exported under. The names are the ones of Microsoft's compiler:
// another system needs its own list here (draw.c and view.c stay as they are).
#pragma once
#include "base.h"
enum { CORE, GUI, WIDGETS, FUSION, FUSION_SCRIPT };
typedef struct { f64 x, y; } PF; typedef struct { f64 x, y, w, h; } RF;      // QPointF, QRectF
typedef struct { i32 spec; u16 a, r, g, b, pad; } COLOR;      // QColor
#define FNS(X) \
  X(CORE, "qVersion", const char *, version, (void)) \
  X(CORE, "?qt_qFindChildren_helper@@YAXPEBVQObject@@AEBVQString@@AEBUQMetaObject@@PEAV?$QList@PEAX@@V?$QFlags@W4FindChildOption@Qt@@@@@Z", void, findChildren, (P, P, P, P, i32)) \
  X(CORE, "?testAttribute@QCoreApplication@@SA_NW4ApplicationAttribute@Qt@@@Z", u8, appHas, (i32)) \
  X(CORE, "?setAttribute@QCoreApplication@@SAXW4ApplicationAttribute@Qt@@_N@Z", void, appSet, (i32, u8)) \
  X(CORE, "?dispose@QListData@@SAXPEAUData@1@@Z", void, dispose, (P)) \
  X(CORE, "?className@QMetaObject@@QEBAPEBDXZ", const char *, className, (P)) \
  X(CORE, "?parent@QObject@@QEBAPEAV1@XZ", P, parentOf, (P)) \
  X(CORE, "?installEventFilter@QObject@@QEAAXPEAV1@@Z", void, watchObject, (P, P)) \
  X(CORE, "?removeEventFilter@QObject@@QEAAXPEAV1@@Z", void, unwatchObject, (P, P)) \
  X(CORE, "?eventFilter@QObject@@UEAA_NPEAV1@PEAVQEvent@@@Z", u8, baseFilter, (P, P, P)) \
  X(CORE, "?fromUtf8@QString@@SA?AV1@PEBDH@Z", P, fromUtf8, (P, const char *, i32)) \
  X(CORE, "??0QString@@QEAA@PEBVQChar@@H@Z", P, newString, (P, const void *, i32)) \
  X(CORE, "??1QString@@QEAA@XZ", void, freeString, (P)) \
  X(WIDGETS, "?topLevelWidgets@QApplication@@SA?AV?$QList@PEAVQWidget@@@@XZ", P, topLevels, (P)) \
  X(WIDGETS, "?allWidgets@QApplication@@SA?AV?$QList@PEAVQWidget@@@@XZ", P, allWidgets, (P)) \
  X(WIDGETS, "?focusWidget@QApplication@@SAPEAVQWidget@@XZ", P, focused, (void)) \
  X(WIDGETS, "?activeWindow@QApplication@@SAPEAVQWidget@@XZ", P, active, (void)) \
  X(WIDGETS, "?setActiveWindow@QApplication@@SAXPEAVQWidget@@@Z", void, activate, (P)) \
  X(WIDGETS, "?font@QApplication@@SA?AVQFont@@XZ", P, appFont, (P)) \
  X(WIDGETS, "??0QWidget@@QEAA@PEAV0@V?$QFlags@W4WindowType@Qt@@@@@Z", P, newWidget, (P, P, i32)) \
  X(WIDGETS, "??1QWidget@@UEAA@XZ", void, endWidget, (P)) \
  X(WIDGETS, "?event@QWidget@@MEAA_NPEAVQEvent@@@Z", u8, baseEvent, (P, P)) \
  X(WIDGETS, "?setAttribute@QWidget@@QEAAXW4WidgetAttribute@Qt@@_N@Z", void, setAttribute, (P, i32, u8)) \
  X(WIDGETS, "?setGeometry@QWidget@@QEAAXAEBVQRect@@@Z", void, setGeometry, (P, const RC *)) \
  X(WIDGETS, "?raise@QWidget@@QEAAXXZ", void, raise, (P)) \
  X(WIDGETS, "?show@QWidget@@QEAAXXZ", void, show, (P)) \
  X(WIDGETS, "?hide@QWidget@@QEAAXXZ", void, hide, (P)) \
  X(WIDGETS, "?close@QWidget@@QEAA_NXZ", u8, close, (P)) \
  X(WIDGETS, "?isVisible@QWidget@@QEBA_NXZ", u8, visible, (P)) \
  X(WIDGETS, "?isMinimized@QWidget@@QEBA_NXZ", u8, minimized, (P)) \
  X(WIDGETS, "?update@QWidget@@QEAAXHHHH@Z", void, update, (P, i32, i32, i32, i32)) \
  X(WIDGETS, "?setMouseTracking@QWidget@@QEAAX_N@Z", void, trackMouse, (P, u8)) \
  X(WIDGETS, "?setCursor@QWidget@@QEAAXAEBVQCursor@@@Z", void, setCursor, (P, P)) \
  X(WIDGETS, "?setFocus@QWidget@@QEAAXW4FocusReason@Qt@@@Z", void, setFocus, (P, i32)) \
  X(WIDGETS, "?clearFocus@QWidget@@QEAAXXZ", void, clearFocus, (P)) \
  X(WIDGETS, "?activateWindow@QWidget@@QEAAXXZ", void, toFront, (P)) \
  X(WIDGETS, "?showText@QToolTip@@SAXAEBVQPoint@@AEBVQString@@PEAVQWidget@@AEBVQRect@@@Z", void, showTip, (const PT *, P, P, const RC *)) \
  X(WIDGETS, "?setFocusProxy@QWidget@@QEAAXPEAV1@@Z", void, setFocusProxy, (P, P)) \
  X(WIDGETS, "?focusProxy@QWidget@@QEBAPEAV1@XZ", P, focusProxy, (P)) \
  X(WIDGETS, "?metric@QWidget@@MEBAHW4PaintDeviceMetric@QPaintDevice@@@Z", i32, metric, (P, i32)) \
  X(WIDGETS, "?window@QWidget@@QEBAPEAV1@XZ", P, topOf, (P)) \
  X(WIDGETS, "?internalWinId@QWidget@@QEBA_KXZ", u64, handleOf, (P)) \
  X(WIDGETS, "?winId@QWidget@@QEBA_KXZ", u64, makeHandle, (P)) \
  X(WIDGETS, "?mapToGlobal@QWidget@@QEBA?AVQPoint@@AEBV2@@Z", P, mapToScreen, (P, PT *, const PT *)) \
  X(WIDGETS, "?mapTo@QWidget@@QEBA?AVQPoint@@PEBV1@AEBV2@@Z", P, mapTo, (P, PT *, P, const PT *)) \
  X(GUI, "??0QCursor@@QEAA@W4CursorShape@Qt@@@Z", P, newCursor, (P, i32)) \
  X(GUI, "??1QCursor@@QEAA@XZ", void, endCursor, (P)) \
  X(GUI, "??0QPainter@@QEAA@PEAVQPaintDevice@@@Z", P, newPainter, (P, P)) \
  X(GUI, "??1QPainter@@QEAA@XZ", void, endPainter, (P)) \
  X(GUI, "?save@QPainter@@QEAAXXZ", void, save, (P)) \
  X(GUI, "?restore@QPainter@@QEAAXXZ", void, restore, (P)) \
  X(GUI, "?translate@QPainter@@QEAAXNN@Z", void, translate, (P, f64, f64)) \
  X(GUI, "?setRenderHint@QPainter@@QEAAXW4RenderHint@1@_N@Z", void, setHint, (P, i32, u8)) \
  X(GUI, "?setOpacity@QPainter@@QEAAXN@Z", void, setOpacity, (P, f64)) \
  X(GUI, "?setClipRect@QPainter@@QEAAXAEBVQRect@@W4ClipOperation@Qt@@@Z", void, setClipRect, (P, const RC *, i32)) \
  X(GUI, "?setClipRect@QPainter@@QEAAXAEBVQRectF@@W4ClipOperation@Qt@@@Z", void, setClipRectF, (P, const RF *, i32)) \
  X(GUI, "?setClipPath@QPainter@@QEAAXAEBVQPainterPath@@W4ClipOperation@Qt@@@Z", void, setClipPath, (P, P, i32)) \
  X(GUI, "?fillRect@QPainter@@QEAAXHHHHAEBVQColor@@@Z", void, fillRect, (P, i32, i32, i32, i32, const COLOR *)) \
  X(GUI, "?fillRect@QPainter@@QEAAXAEBVQRectF@@AEBVQColor@@@Z", void, fillRectF, (P, const RF *, const COLOR *)) \
  X(GUI, "?fillRect@QPainter@@QEAAXAEBVQRectF@@AEBVQBrush@@@Z", void, fillRectB, (P, const RF *, P)) \
  X(GUI, "?fillPath@QPainter@@QEAAXAEBVQPainterPath@@AEBVQBrush@@@Z", void, fillPath, (P, P, P)) \
  X(GUI, "?strokePath@QPainter@@QEAAXAEBVQPainterPath@@AEBVQPen@@@Z", void, strokePath, (P, P, P)) \
  X(GUI, "?drawImage@QPainter@@QEAAXAEBVQPointF@@AEBVQImage@@@Z", void, drawImageF, (P, const PF *, P)) \
  X(GUI, "?drawImage@QPainter@@QEAAXAEBVQRectF@@AEBVQImage@@0V?$QFlags@W4ImageConversionFlag@Qt@@@@@Z", void, drawImagePart, (P, const RF *, P, const RF *, i32)) \
  X(GUI, "?setFont@QPainter@@QEAAXAEBVQFont@@@Z", void, setFont, (P, P)) \
  X(GUI, "?setPen@QPainter@@QEAAXAEBVQColor@@@Z", void, setPenColor, (P, const COLOR *)) \
  X(GUI, "??0QPainterPath@@QEAA@XZ", P, newPath, (P)) \
  X(GUI, "??1QPainterPath@@QEAA@XZ", void, endPath, (P)) \
  X(GUI, "?moveTo@QPainterPath@@QEAAXNN@Z", void, moveTo, (P, f64, f64)) \
  X(GUI, "?lineTo@QPainterPath@@QEAAXNN@Z", void, lineTo, (P, f64, f64)) \
  X(GUI, "?cubicTo@QPainterPath@@QEAAXNNNNNN@Z", void, cubicTo, (P, f64, f64, f64, f64, f64, f64)) \
  X(GUI, "?closeSubpath@QPainterPath@@QEAAXXZ", void, closePath, (P)) \
  X(GUI, "??0QBrush@@QEAA@AEBVQColor@@W4BrushStyle@Qt@@@Z", P, newBrush, (P, const COLOR *, i32)) \
  X(GUI, "??0QBrush@@QEAA@AEBVQGradient@@@Z", P, brushOfGradient, (P, P)) \
  X(GUI, "??1QBrush@@QEAA@XZ", void, endBrush, (P)) \
  X(GUI, "??0QPen@@QEAA@AEBVQBrush@@NW4PenStyle@Qt@@W4PenCapStyle@3@W4PenJoinStyle@3@@Z", P, newPen, (P, P, f64, i32, i32, i32)) \
  X(GUI, "?setDashPattern@QPen@@QEAAXAEBV?$QVector@N@@@Z", void, setDash, (P, P)) \
  X(GUI, "??1QPen@@QEAA@XZ", void, endPen, (P)) \
  X(GUI, "??0QLinearGradient@@QEAA@NNNN@Z", P, newLinear, (P, f64, f64, f64, f64)) \
  X(GUI, "??0QRadialGradient@@QEAA@NNN@Z", P, newRadial, (P, f64, f64, f64)) \
  X(GUI, "?setColorAt@QGradient@@QEAAXNAEBVQColor@@@Z", void, setStop, (P, f64, const COLOR *)) \
  X(GUI, "??1QGradient@@QEAA@XZ", void, endGradient, (P)) \
  X(GUI, "?setPixelSize@QFont@@QEAAXH@Z", void, setPixelSize, (P, i32)) \
  X(GUI, "?setWeight@QFont@@QEAAXH@Z", void, setWeight, (P, i32)) \
  X(GUI, "?setItalic@QFont@@QEAAX_N@Z", void, setItalic, (P, u8)) \
  X(GUI, "?setFamily@QFont@@QEAAXAEBVQString@@@Z", void, setFamily, (P, P)) \
  X(GUI, "?setStyleHint@QFont@@QEAAXW4StyleHint@1@W4StyleStrategy@1@@Z", void, setStyleHint, (P, i32, i32)) \
  X(GUI, "?setHintingPreference@QFont@@QEAAXW4HintingPreference@1@@Z", void, setHinting, (P, i32)) \
  X(GUI, "??0QFontMetricsF@@QEAA@AEBVQFont@@@Z", P, newMetrics, (P, P)) \
  X(GUI, "?horizontalAdvance@QFontMetricsF@@QEBANAEBVQString@@H@Z", f64, advance, (P, P, i32)) \
  X(GUI, "?ascent@QFontMetricsF@@QEBANXZ", f64, ascent, (P)) \
  X(GUI, "??0QStaticText@@QEAA@AEBVQString@@@Z", P, newStatic, (P, P)) \
  X(GUI, "??1QStaticText@@QEAA@XZ", void, endStatic, (P)) \
  X(GUI, "?setTextFormat@QStaticText@@QEAAXW4TextFormat@Qt@@@Z", void, setTextFormat, (P, i32)) \
  X(GUI, "?drawStaticText@QPainter@@QEAAXAEBVQPointF@@AEBVQStaticText@@@Z", void, drawStatic, (P, const PF *, P)) \
  X(GUI, "??0QImage@@QEAA@HHW4Format@0@@Z", P, newImage, (P, i32, i32, i32)) \
  X(GUI, "??1QImage@@UEAA@XZ", void, endImage, (P)) \
  X(GUI, "?fill@QImage@@QEAAXI@Z", void, imageFill, (P, u32)) \
  X(GUI, "?setDevicePixelRatio@QImage@@QEAAXN@Z", void, imageRatio, (P, f64)) \
  X(GUI, "?bits@QImage@@QEAAPEAEXZ", u8 *, imageBits, (P)) \
  X(GUI, "?bytesPerLine@QImage@@QEBAHXZ", i32, imageRow, (P))
#define X(d, n, r, f, a) r (*f) a;
static struct { FNS(X) } q;
#undef X
#define X(d, n, r, f, a) { d, n },
static const struct { i32 lib; const char *name; } NAMES[] = { FNS(X) };
#undef X
static P NONE, NONAME;                                       // an empty QList, a null QString

// ---- how Qt 5.15 lays out what is read here directly (64 bit) ----
enum { WIDGET_SIZE = 48, WIDGET_VIRTUALS = 45, VT_META = 0, VT_END = 3, VT_EVENT = 4, VT_FILTER = 5 };
#define AT(o, off, type) (*(type *)((u8 *)(o) + (off)))
static P device(P widget) { return (u8 *)widget + 16; }      // its QPaintDevice
static RC *inside(P widget) { return (RC *)(AT(widget, 40, u8 *) + 20); }      // QWidgetData::crect
static i32 wide(P w) { RC *g = inside(w); return g->r - g->l + 1; }      // a window's isn't at 0, 0
static i32 high(P w) { RC *g = inside(w); return g->b - g->t + 1; }
static P meta(P o) { return ((P (*)(P))AT(o, 0, P *)[VT_META])(o); }
typedef struct { i32 ref, alloc, begin, end; P at[1]; } LIST;
static void drop(LIST *l) { if ((P)l != NONE) q.dispose(l); }
enum { E_PRESS = 2, E_RELEASE = 3, E_DOUBLE = 4, E_MOVE = 5, E_KEY = 6, E_KEYUP = 7, E_FOCUS = 8, E_BLUR = 9, E_ENTER = 10, E_LEAVE = 11, E_PAINT = 12,
  E_MOVED = 13, E_RESIZE = 14, E_GONE = 16, E_SHOW = 17, E_HIDE = 18, E_WHEEL = 31, E_SHORTCUT = 51, E_CHILD = 68, E_NO_CHILD = 71, E_CONTEXT = 82, E_TIP = 110 };
static i32 kind(P e) { return AT(e, 16, u16); }
static void accept(P e) { AT(e, 18, u16) |= 4; }
#define E_CHILD_OF(e) AT(e, 24, P)
#define E_MODS(e) AT(e, 24, u32)                             // of every mouse, wheel and key event
#define E_POS(e) (&AT(e, 32, PF))                            // mouse and wheel: in the widget
#define E_SCREEN(e) (&AT(e, 64, PF))                         // mouse: on the screen
#define E_BUTTON(e) AT(e, 80, u32)
#define E_BUTTONS(e) AT(e, 84, u32)
#define E_WHEEL_BY(e) AT(e, 72, PT)                          // angleDelta
#define E_WHEEL_BUTTONS(e) AT(e, 88, u32)
#define E_TIP_POS(e) (&AT(e, 24, PT))                        // tooltip: in the widget, and [1] on the screen
#define E_TEXT(e) AT(e, 32, P)                               // key: QString
#define E_QKEY(e) AT(e, 40, i32)                             // key: Qt's number for it
#define E_VK(e) AT(e, 48, u32)                               // key: the system's own number for it
#define E_REPEAT(e) (AT(e, 56, u16) >> 15 & 1)
