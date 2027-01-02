import type { RegionBox, RegionPatch, ScreenshotRegion } from '../_utils/regions'

import React from 'react'

import { pick } from 'es-toolkit'
import { toast } from 'sonner'
import { useShallow } from 'zustand/shallow'

import { useLocalStore } from '@/store/local'
import { cropCapture } from '@/utils/image'
import { pickFile, pickFolder, readTextFile, saveFile, writeBase64File, writeTextFile } from '@/utils/invoke'
import { isTauriRuntime } from '@/utils/tauri'

import { clampBox, joinPath, parseRegionConfig, pngFileName, serializeRegionConfig } from '../_utils/regions'

/**
 * 截图区域的本地保存、编辑、导入导出与图片保存
 */
export function useScreenshotRegions(capture: Invoke.PickCapture | null) {
  const [saving, setSaving] = React.useState(false)

  const { screenshotRegions: regions, setScreenshotRegions: setRegions } = useLocalStore(
    useShallow(state => pick(state, ['screenshotRegions', 'setScreenshotRegions']))
  )

  const selectedRegions = regions.filter(region => region.selected !== false)

  const addRegion = (box: RegionBox) => {
    if (!capture) return

    const clamped = clampBox(box, capture.width, capture.height)

    setRegions(current => [...current, { id: Date.now(), name: '', selected: true, ...clamped }])
  }

  const updateRegion = (id: number, patch: RegionPatch) => {
    setRegions(current => {
      return current.map(region => {
        if (region.id !== id) return region

        const next = { ...region, ...patch }

        return capture ? { ...next, ...clampBox(next, capture.width, capture.height) } : next
      })
    })
  }

  const removeRegion = (id: number) => {
    setRegions(current => current.filter(region => region.id !== id))
  }

  const clearRegions = () => {
    setRegions([])
  }

  const importRegions = async () => {
    if (!isTauriRuntime()) {
      toast.error('区域配置导入只能在桌面端使用')
      return
    }

    try {
      const path = await pickFile('选择截图区域配置', ['json'])

      if (!path) return

      const content = await readTextFile(path)

      if (content === null) {
        toast.error('无法读取区域配置文件')
        return
      }

      const imported = parseRegionConfig(content)
      const firstId = Date.now()

      const nextRegions = imported.map((region, index) => {
        const item = { id: firstId + index, ...region }

        return capture ? { ...item, ...clampBox(item, capture.width, capture.height) } : item
      })

      setRegions(nextRegions)
      toast.success(`已导入 ${nextRegions.length} 个区域`)
    } catch (error) {
      toast.error(String(error))
    }
  }

  const exportRegions = async () => {
    if (!isTauriRuntime()) {
      toast.error('区域配置导出只能在桌面端使用')
      return
    }

    if (regions.length === 0) {
      toast.error('还没有可导出的区域')
      return
    }

    try {
      const path = await saveFile('导出截图区域配置', 'screenshot-regions.json', ['json'])

      if (!path) return

      await writeTextFile(path, serializeRegionConfig(regions))
      toast.success(`已导出 ${regions.length} 个区域配置`)
    } catch (error) {
      toast.error(String(error))
    }
  }

  const saveRegions = async () => {
    if (!isTauriRuntime()) {
      toast.error('截图保存只能在桌面端使用')
      return
    }

    if (!capture) {
      toast.error('请先获取截图')
      return
    }

    if (selectedRegions.length === 0) {
      toast.error('请先勾选至少一个截图区域')
      return
    }

    const prepared: { fileName: string; region: ScreenshotRegion }[] = []
    const seen = new Set<string>()

    for (const [index, region] of selectedRegions.entries()) {
      if (!region.name.trim()) {
        toast.error(`第 ${index + 1} 个区域缺少名称`)
        return
      }

      const fileName = pngFileName(region.name)
      const key = fileName.toLowerCase()

      if (seen.has(key)) {
        toast.error(`区域文件名重复：${fileName}`)
        return
      }

      seen.add(key)
      prepared.push({ fileName, region })
    }

    let folder: null | string

    try {
      folder = await pickFolder('选择截图保存路径')
    } catch (error) {
      toast.error(String(error))
      return
    }

    if (!folder) return

    setSaving(true)

    let saved = 0

    try {
      for (const { fileName, region } of prepared) {
        const content = await cropCapture(capture, region)

        await writeBase64File(joinPath(folder, fileName), content)
        saved += 1
      }

      toast.success(`已保存 ${saved} 张截图到 ${folder}`)
    } catch (error) {
      toast.error(saved > 0 ? `已保存 ${saved} 张，后续失败：${String(error)}` : String(error))
    } finally {
      setSaving(false)
    }
  }

  return {
    addRegion,
    clearRegions,
    exportRegions,
    importRegions,
    regions,
    removeRegion,
    saveRegions,
    saving,
    selectedRegions,
    updateRegion
  }
}
