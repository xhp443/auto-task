"""COM / WinRT 对象的底层封装：按虚表下标调方法、引用计数与接口转换。"""

import ctypes
import uuid
from ctypes import POINTER, Structure, byref, c_long, c_uint, c_ulong, c_void_p

HRESULT = c_long

# IUnknown 的三个方法，WinRT 的 IInspectable 接口也是从它们开始
_QUERY_INTERFACE = 0
_RELEASE = 2


class GUID(Structure):
    _fields_ = [
        ("Data1", c_uint),
        ("Data2", ctypes.c_ushort),
        ("Data3", ctypes.c_ushort),
        ("Data4", ctypes.c_ubyte * 8),
    ]


def guid(text: str) -> GUID:
    """GUID 的内存布局就是 UUID 的小端字节序。"""
    return GUID.from_buffer_copy(uuid.UUID(text).bytes_le)


def iid_pointer(iid: GUID) -> c_void_p:
    """把 GUID 转成可以直接当 `REFIID` 参数传的指针。"""
    return ctypes.cast(byref(iid), c_void_p)


def mask(hr: int) -> int:
    """HRESULT 是有符号的，比较前统一按 32 位无符号看。"""
    return hr & 0xFFFFFFFF


def check(hr: int, action: str) -> None:
    if mask(hr) != 0:
        raise RuntimeError(f"{action} 返回 HRESULT {mask(hr):#010x}")


def method(pointer: int, index: int, argtypes: tuple[type, ...], restype: type | None = HRESULT):
    prototype = ctypes.WINFUNCTYPE(restype, c_void_p, *argtypes)
    vtable = ctypes.cast(pointer, POINTER(POINTER(c_void_p))).contents

    return prototype(vtable[index])


def call(pointer: int, index: int, argtypes: tuple[type, ...], *args: object) -> int:
    return method(pointer, index, argtypes)(pointer, *args)


def void_call(pointer: int, index: int, argtypes: tuple[type, ...], *args: object) -> None:
    """返回 void 的 COM 方法，不能像 HRESULT 那样检查返回值。"""
    method(pointer, index, argtypes, None)(pointer, *args)


def release(pointer: int | None) -> None:
    """减引用计数；传 0 或 None 时什么都不做。"""
    if pointer:
        method(pointer, _RELEASE, (), c_ulong)(pointer)


def require(value: int | None, action: str) -> int:
    """COM 调用成功时也保证拿到接口指针，否则说明对象已经失效。"""
    if not value:
        raise RuntimeError(f"{action} 没有返回接口")

    return value


def query_interface(pointer: int, iid: GUID, action: str = "QueryInterface") -> int:
    out = c_void_p()
    check(call(pointer, _QUERY_INTERFACE, (c_void_p, POINTER(c_void_p)), iid_pointer(iid), byref(out)), action)

    return require(out.value, action)


def find_interface(pointer: int, iid: GUID) -> int:
    """找一个接口，对象没实现它时返回 0（有些接口只有新系统才有）。"""
    out = c_void_p()

    if mask(call(pointer, _QUERY_INTERFACE, (c_void_p, POINTER(c_void_p)), iid_pointer(iid), byref(out))) != 0:
        return 0

    return out.value or 0
