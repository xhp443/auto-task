/**
 * 元素的属性，但不包含事件
 */
type ElementPropsWithoutEvents<T extends Element> = Omit<React.HTMLAttributes<T>, PickStartsWith<keyof React.DOMAttributes<T>, 'on'>>

/**
 * 选择对象以 `D` 开头的键
 */
type PickStartsWith<T, D extends string> = {
  [K in keyof T as K extends StartsWith<D> ? K : never]: T[K]
}

type RecordValue = Record<string, unknown>

/**
 * 以 `T` 开头的字符串
 */
type StartsWith<T extends string> = `${T}${string}`
