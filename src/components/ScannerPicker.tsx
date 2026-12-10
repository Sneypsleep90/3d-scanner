import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { availableProfiles, useSceneStore } from '../store/sceneStore'
import { SelectField } from './ui'

export function ScannerPicker({
  open,
  close,
  onEditProfile,
}: {
  open: boolean
  close: () => void
  onEditProfile: (id: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { scannerProfiles, catalog, addScanner } = useSceneStore(
    useShallow((state) => ({
      scannerProfiles: state.config.scannerProfiles,
      catalog: state.catalog,
      addScanner: state.addScanner,
    })),
  )
  const profiles = useMemo(
    () => availableProfiles({ scannerProfiles }, catalog),
    [scannerProfiles, catalog],
  )
  const [chosen, setChosen] = useState('')
  const profile = profiles.find((item) => item.id === chosen) ?? profiles[0]
  const selected = useSceneStore((s) => s.selection)
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
    if (!open && dialog.current?.open) dialog.current?.close()
  }, [open])
  return (
    <dialog
      ref={dialog}
      className="scanner-picker"
      aria-labelledby="scanner-picker-title"
      onCancel={close}
      onClose={close}
    >
      <div className="picker-heading">
        <h2 id="scanner-picker-title">Добавить сканер</h2>
        <button aria-label="Закрыть выбор профиля" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <SelectField
        label="Профиль нового сканера"
        value={profile?.id ?? ''}
        options={profiles.map((item) => ({ value: item.id, label: item.name }))}
        onChange={setChosen}
      />
      <p>
        {profile?.dataSource === 'demo'
          ? 'Учебная оптика: результат остаётся геометрической оценкой.'
          : 'Характеристики и источник данных сохраняются в профиле.'}
      </p>
      <button
        className="primary-button full-width"
        disabled={!profile}
        onClick={() => {
          if (profile) {
            addScanner(profile.id)
            close()
          }
        }}
      >
        Добавить выбранный сканер
      </button>
      <div className="picker-secondary-actions">
        <button
          className="outline-button"
          onClick={() => {
            onEditProfile(useSceneStore.getState().createProfile())
          }}
        >
          Создать новый профиль
        </button>
        <button
          className="outline-button"
          disabled={selected.kind !== 'scanner'}
          onClick={() => {
            if (selected.kind === 'scanner') useSceneStore.getState().duplicateScanner(selected.id)
            close()
          }}
        >
          Добавить копию выбранного сканера
        </button>
      </div>
    </dialog>
  )
}
