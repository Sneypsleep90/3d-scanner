import { memo, useMemo, useState } from 'react'
import { ArrowRightLeft, Crosshair, Plus } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { availableProfiles, useSceneStore } from '../store/sceneStore'
import { LAYOUT_NAMES } from '../store/defaults'
import type { LayoutKind } from '../types/config'
import { NumberField, SelectField } from './ui'

export const LayoutToolbar = memo(function LayoutToolbar({ compare }: { compare: () => void }) {
  const { scannerProfiles, catalog, setLayout, addScanner } = useSceneStore(
    useShallow((state) => ({
      scannerProfiles: state.config.scannerProfiles,
      catalog: state.catalog,
      setLayout: state.setLayout,
      addScanner: state.addScanner,
    })),
  )
  const [count, setCount] = useState(() => useSceneStore.getState().config.scanners.length || 2)
  const [layout, setType] = useState<LayoutKind>('opposite')
  const [profileId, setProfileId] = useState(
    () => useSceneStore.getState().config.scanners[0]?.profileId ?? '',
  )
  const profiles = useMemo(
    () => availableProfiles({ scannerProfiles }, catalog),
    [scannerProfiles, catalog],
  )
  const effectiveProfile =
    profiles.find((item) => item.id === profileId)?.id ?? profiles[0]?.id ?? ''
  const [distance, setDistance] = useState(1750)
  const [quick, setQuick] = useState('custom')
  return (
    <section className="layout-toolbar" aria-label="Свободный шаблон размещения">
      <span className="layout-caption">
        <Crosshair size={15} />
        Разместить сканеры
      </span>
      <SelectField
        label="Профиль для размещения"
        value={effectiveProfile}
        onChange={setProfileId}
        options={profiles.map((item) => ({ value: item.id, label: item.name }))}
      />
      <SelectField
        label="Быстрый шаблон"
        value={quick}
        options={[
          { value: 'custom', label: 'Произвольная конфигурация' },
          { value: 'left-1', label: '1 сканер слева' },
          { value: 'right-1', label: '1 сканер справа' },
          { value: 'opposite-2', label: '2 сканера · по одному слева и справа' },
          { value: 'opposite-4', label: '4 сканера · по два с каждой стороны' },
          { value: 'opposite-6', label: '6 сканеров · по три с каждой стороны' },
        ]}
        onChange={(value) => {
          setQuick(value)
          const [kind, quantity] = value.split('-')
          if (kind === 'left' || kind === 'right' || kind === 'opposite') {
            setType(kind)
            setCount(Number(quantity))
          }
        }}
      />
      <NumberField
        label="Количество"
        ariaLabel="Количество сканеров в шаблоне"
        value={count}
        min={0}
        step={1}
        unit="шт."
        onChange={(value) => {
          setCount(Math.floor(value))
          setQuick('custom')
        }}
      />
      <SelectField
        label="Стороны установки"
        value={layout}
        onChange={(value) => {
          setType(value as LayoutKind)
          setQuick('custom')
        }}
        options={Object.entries(LAYOUT_NAMES).map(([value, label]) => ({ value, label }))}
      />
      <NumberField
        label="Отступ от зоны"
        value={distance}
        min={1}
        step={50}
        unit="мм"
        onChange={setDistance}
      />
      <button
        className="outline-button"
        aria-label="Применить шаблон размещения"
        onClick={() => setLayout({ count, layout, distance: distance / 1000 }, effectiveProfile)}
      >
        Применить
      </button>
      <button
        className="icon-button"
        aria-label="Добавить сканер вручную"
        title="Добавить сканер вручную"
        onClick={() => addScanner()}
      >
        <Plus size={16} />
      </button>
      <button className="compare-button" onClick={compare}>
        <ArrowRightLeft size={14} />
        Сравнить
      </button>
      <small>Шаблон заменит текущие сканеры и стойки</small>
    </section>
  )
})
