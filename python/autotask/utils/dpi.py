"""让进程按物理像素处理屏幕坐标。"""

import ctypes

# DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
_PER_MONITOR_AWARE_V2 = ctypes.c_void_p(-4)

# PROCESS_PER_MONITOR_DPI_AWARE
_PER_MONITOR_AWARE = 2


def enable() -> None:
    """把当前进程设为「每显示器 DPI 感知」。

    Python 默认是 DPI 不感知的：系统会把屏幕坐标按缩放比例虚拟化，
    `GetCursorPos`、`GetSystemMetrics` 拿到的是逻辑坐标，而 `SendInput`
    的绝对坐标按物理屏幕换算，结果鼠标会落到「设置坐标 × 缩放比例」的位置。

    必须在任何坐标相关的调用之前执行；调一次即可，已经感知的进程会静默跳过。
    """
    user32 = ctypes.windll.user32

    if _set_context(user32):
        return

    if _set_awareness():
        return

    _set_legacy(user32)


def _set_context(user32: ctypes.WinDLL) -> bool:
    """Windows 10 1703+：每显示器 v2。"""
    try:
        set_context = user32.SetProcessDpiAwarenessContext
    except AttributeError:
        return False

    set_context.argtypes = [ctypes.c_void_p]
    set_context.restype = ctypes.c_bool

    return bool(set_context(_PER_MONITOR_AWARE_V2))


def _set_awareness() -> bool:
    """Windows 8.1+：每显示器感知。"""
    try:
        shcore = ctypes.windll.shcore
    except (AttributeError, OSError):
        return False

    try:
        return shcore.SetProcessDpiAwareness(_PER_MONITOR_AWARE) == 0
    except (AttributeError, OSError):
        return False


def _set_legacy(user32: ctypes.WinDLL) -> None:
    """老系统：只能设成系统级感知。"""
    try:
        user32.SetProcessDPIAware()
    except (AttributeError, OSError):
        pass
