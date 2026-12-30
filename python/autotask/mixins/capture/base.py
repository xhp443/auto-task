"""截图能力。"""

import sys
from pathlib import Path

import win32gui

from ...utils.config import CaptureMethod, current
from ...utils.geometry import Region
from ...utils.window import WindowInfo, handle_of
from ..base import ScriptSupport
from . import _dxgi, _wgc
from .frame import Frame


class CaptureMixin(ScriptSupport):
    """截图相关方法。"""

    def grab(
        self,
        window: WindowInfo | int | None = None,
        *,
        method: CaptureMethod | None = None,
        region: Region | None = None,
        cursor: bool = False,
    ) -> Frame:
        """抓一张目标窗口的画面，供识别或调试使用。

        Args:
            window: 目标窗口，不传时用脚本的默认窗口。
            method: 临时改用别的截图方式，不传时用设置里的。
            region: 只保留这块比例区域，按画面比例给 `(x, y, width, height)`，取值 0~1。
            cursor: 是否把鼠标指针一起截进去，默认不截；只有 WGC 支持，DXGI 桌面复制拿不到指针。
        """
        frame = _capture_hwnd(self._target(window), method=method, cursor=cursor)

        if region is not None:
            frame = frame.cut_region(*region)

        return frame

    def screenshot(self, directory: str | Path, name: str = "debug") -> Frame:
        """抓一张当前画面保存为图片，并返回它。

        Args:
            directory: 保存目录，必须是绝对路径，不存在会自动创建。
            name: 截图名称，用作文件名；没有扩展名时补 `.png`。
        """
        folder = Path(directory).expanduser()

        if not folder.is_absolute():
            raise ValueError(f"截图保存目录必须是绝对路径：{directory}")

        frame = self.grab()
        filename = name.strip() or "debug"

        if not Path(filename).suffix:
            filename = f"{filename}.png"

        path = frame.save(folder / filename)
        note = "，已做 HDR→SDR" if frame.hdr else ""

        self.logger.info(
            f"截图 {name}：{frame.width}×{frame.height}，来源 {frame.source}{note}，屏幕起点 {frame.origin[0]},{frame.origin[1]}，已保存到 {path}"
        )

        return frame


def capture_frame(
    target: WindowInfo | int | None = None,
    *,
    method: CaptureMethod | None = None,
    cursor: bool = False,
) -> Frame:
    """按设置里的截图方式抓一张画面。

    两种方式都能抓 HDR 显示器：抓到原生 HDR 画面后按显示器的 SDR 白电平转成 8 位 sRGB，WGC 用 FP16 帧池，DXGI 用桌面复制出来的 FP16 纹理。

    Args:
        target: 目标窗口；不传时抓主显示器的整屏画面。
        method: 临时改用别的截图方式，不传时用设置里的。
        cursor: 是否把鼠标指针一起截进去，默认不截；只有 WGC 支持，DXGI 桌面复制拿不到指针。
    """
    hwnd = None if target is None else handle_of(target)

    return _capture_hwnd(hwnd, method=method, cursor=cursor)


def _capture_hwnd(hwnd: int | None, *, method: CaptureMethod | None = None, cursor: bool = False) -> Frame:
    source: CaptureMethod = method or current().capture_method
    hdr = False

    match source:
        case "wgc":
            if hwnd is None:
                image, origin, hdr = _wgc.grab_screen(cursor)
            else:
                image, origin, hdr = _wgc.grab(hwnd, cursor)
        case "dxgi":
            try:
                if hwnd is None:
                    image, origin, hdr = _dxgi.grab_screen()
                else:
                    image, origin, hdr = _dxgi.grab(_anchor(hwnd))
            except RuntimeError as error:
                # 远程桌面、锁屏等会话里桌面复制不可用，退回 WGC 至少还能抓目标窗口
                _warn_dxgi(str(error))
                if hwnd is None:
                    image, origin, hdr = _wgc.grab_screen(cursor)
                else:
                    image, origin, hdr = _wgc.grab(hwnd, cursor)
                source = "wgc"
        case _:
            raise NotImplementedError(f"截图方式 {source} 尚未实现")

    return Frame(image=image, origin=origin, source=source, hdr=hdr, hwnd=hwnd)


def _anchor(hwnd: int) -> tuple[int, int]:
    """桌面复制按显示器取整屏，用窗口中心点决定抓哪块屏。"""
    left, top, right, bottom = win32gui.GetWindowRect(hwnd)

    return (left + right) // 2, (top + bottom) // 2


# 桌面复制退回 WGC 只提示一次，避免每次截图都刷屏
_warned_dxgi = False


def _warn_dxgi(reason: str) -> None:
    """桌面复制在当前会话不可用时提示一次。"""
    global _warned_dxgi

    if _warned_dxgi:
        return

    _warned_dxgi = True

    print(f"[warning] 桌面复制不可用（{reason}），已退回 WGC 截图", file=sys.stderr, flush=True)
