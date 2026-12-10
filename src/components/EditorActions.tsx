import { memo, useEffect, type ReactNode } from 'react'
import {
  Copy,
  Move3D,
  Plus,
  Redo2,
  Rotate3D,
  Trash2,
  Undo2,
} from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useSceneStore } from '../store/sceneStore'
import { IconButton } from './ui'

function duplicateSelection() {
  const state = useSceneStore.getState(),
    selection = state.selection
  if (selection.kind === 'scanner') state.duplicateScanner(selection.id)
  else if (selection.kind === 'barcode') state.duplicateBarcode(selection.id)
  else if (selection.kind === 'container') state.duplicateContainer(selection.id)
  else if (selection.kind === 'stand') state.duplicateStand(selection.id)
}
function removeSelection() {
  const state = useSceneStore.getState(),
    selection = state.selection
  if (selection.kind === 'scanner') state.removeScanner(selection.id)
  else if (selection.kind === 'barcode') state.removeBarcode(selection.id)
  else if (selection.kind === 'container') state.removeContainer(selection.id)
  else if (selection.kind === 'stand') state.removeStand(selection.id)
}
export const EditorActions = memo(function EditorActions({
  catalog,
  children,
}: {
  catalog: () => void
  children?: ReactNode
}) {
  const {
    editable,
    canUndo,
    canRedo,
    undo,
    redo,
    transformMode,
    setTransformMode,
  } = useSceneStore(
    useShallow((state) => ({
      editable: 'id' in state.selection,
      canUndo: state.past.length > 0,
      canRedo: state.future.length > 0,
      undo: state.undo,
      redo: state.redo,
      transformMode: state.transformMode,
      setTransformMode: state.setTransformMode,
    })),
  )
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLElement &&
        (event.target.closest('input, textarea, select, [contenteditable="true"]') ||
          document.querySelector('dialog[open]'))
      )
        return
      const state = useSceneStore.getState()
      if ((event.metaKey || event.ctrlKey) && event.code === 'KeyZ') {
        event.preventDefault()
        if (event.shiftKey) state.redo()
        else state.undo()
      } else if ((event.metaKey || event.ctrlKey) && event.code === 'KeyY') {
        event.preventDefault()
        state.redo()
      } else if ((event.metaKey || event.ctrlKey) && event.code === 'KeyD') {
        event.preventDefault()
        duplicateSelection()
      } else if (event.key === 'Delete') {
        event.preventDefault()
        removeSelection()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
  return (
    <section className="editor-actions" aria-label="Действия редактора">
      <button
        className="primary-button"
        title="Добавить сканер"
        aria-label="Добавить сканер"
        onClick={catalog}
      >
        <Plus size={14} />
        <span>Добавить сканер</span>
      </button>
      <IconButton
        icon={Copy}
        label="Дублировать выбранный объект"
        disabled={!editable}
        onClick={duplicateSelection}
      />
      <IconButton
        icon={Trash2}
        label="Удалить выбранный объект"
        disabled={!editable}
        onClick={removeSelection}
      />
      <span className="toolbar-divider" />
      <IconButton
        icon={Move3D}
        label="Инструмент перемещения"
        active={transformMode === 'translate'}
        onClick={() => setTransformMode('translate')}
      />
      <IconButton
        icon={Rotate3D}
        label="Инструмент вращения"
        active={transformMode === 'rotate'}
        onClick={() => setTransformMode('rotate')}
      />
      <span className="toolbar-divider" />
      <IconButton icon={Undo2} label="Отменить действие" disabled={!canUndo} onClick={undo} />
      <IconButton icon={Redo2} label="Повторить действие" disabled={!canRedo} onClick={redo} />
      <span className="toolbar-divider" />
      {children}
    </section>
  )
})
