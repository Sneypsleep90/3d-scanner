import {
  CODE_NAMES,
  type Scanner,
  type ScannerProfile,
  type SpecificationSource,
} from '../types/config'

export const NUMERIC_SPECIFICATIONS = {
  resolutionWidth: [
    'Разрешение по горизонтали',
    'Horizontal resolution',
    'px',
    'Число пикселей по ширине изображения. Нужно для перевода проекции в PPM.',
    'Imager / Image resolution',
    1,
  ],
  resolutionHeight: [
    'Разрешение по вертикали',
    'Vertical resolution',
    'px',
    'Число пикселей по высоте. Нужно для PPM, перспективы и высоты штрихов.',
    'Imager / Image resolution',
    1,
  ],
  horizontalFov: [
    'Горизонтальный угол обзора',
    'Horizontal field of view (HFOV)',
    '°',
    'Ширина углового охвата. Определяет попадание кода в кадр и масштаб изображения.',
    'Optics / Field of view',
    1,
  ],
  verticalFov: [
    'Вертикальный угол обзора',
    'Vertical field of view (VFOV)',
    '°',
    'Высота углового охвата. Определяет попадание кода в кадр и масштаб изображения.',
    'Optics / Field of view',
    1,
  ],
  sensorWidth: [
    'Ширина сенсора',
    'Sensor width',
    'мм',
    'Физический размер активной области. Вместе с фокусом даёт HFOV; не нужен при заданных углах.',
    'Imager / Active sensor dimensions',
    1,
  ],
  sensorHeight: [
    'Высота сенсора',
    'Sensor height',
    'мм',
    'Физический размер активной области. Вместе с фокусом даёт VFOV; не нужен при заданных углах.',
    'Imager / Active sensor dimensions',
    1,
  ],
  focalLength: [
    'Фокусное расстояние',
    'Focal length',
    'мм',
    'Определяет угловой масштаб совместно с сенсором. Альтернатива заданным углам FOV.',
    'Lens / Focal length',
    1,
  ],
  minDistance: [
    'Минимальная рабочая дистанция',
    'Minimum working distance',
    'мм',
    'Ближняя граница рабочего диапазона от оптического центра до всей площади кода. Нужна для проверки ближайшей точки.',
    'Reading range / Working distance',
    1000,
  ],
  maxDistance: [
    'Максимальная рабочая дистанция',
    'Maximum working distance',
    'мм',
    'Дальняя граница рабочего диапазона. Даже самый дальний угол этикетки должен оставаться внутри диапазона.',
    'Reading range / Working distance',
    1000,
  ],
  depthOfFieldNear: [
    'Глубина резкости · ближняя граница',
    'Depth of field (near limit)',
    'мм',
    'Начало диапазона резкости вдоль оптической оси. Рабочая дистанция сама по себе не подтверждает фокус.',
    'Optics / Depth of field for selected lens and module size',
    1000,
  ],
  depthOfFieldFar: [
    'Глубина резкости · дальняя граница',
    'Depth of field (far limit)',
    'мм',
    'Конец диапазона резкости вдоль оптической оси. Проверяется вся глубина наклонённой этикетки.',
    'Optics / Depth of field for selected lens and module size',
    1000,
  ],
  minPixelsPerModule: [
    'Минимальный допустимый PPM',
    'Minimum pixels per module',
    'px/модуль',
    'Сколько пикселей нужно на минимальный модуль. Сравнивается с худшим локальным масштабом. Может заменяться применимой картой чтения.',
    'Decoding / Minimum resolution or reading performance chart',
    1,
  ],
  minModuleWidth: [
    'Минимальная ширина модуля',
    'Minimum module width / X-dimension',
    'мм',
    'Минимальный различимый штрих. Дополнительное ограничение, если оно известно; карта должна соответствовать типу кода и дистанции.',
    'Reading performance / Minimum element width',
    1000,
  ],
  maxReadAngle: [
    'Допустимый угол считывания',
    'Maximum reading angle / Skew',
    '°',
    'Предельный наклон нормали этикетки к направлению на сканер. Дополнительно действует ограничение угла сцены.',
    'Reading characteristics / Pitch, skew and tilt',
    1,
  ],
  maxCodes: [
    'Максимум кодов в кадре',
    'Maximum codes per image',
    'шт.',
    'Число физических кодов, доступных для одновременного считывания. Нужен только при нескольких видимых экземплярах.',
    'Decoding / Multi-code reading / Maximum symbols',
    1,
  ],
} as const
export type NumericSpecification = keyof typeof NUMERIC_SPECIFICATIONS
export type SpecificationKey =
  | NumericSpecification
  | 'fovTable'
  | 'readingMapSymbologies'
  | 'supportsInverse'
  | 'supportsMulticode'
  | `supportedCodes.${keyof typeof CODE_NAMES}`
export const SOURCE_NAMES: Record<SpecificationSource['kind'], string> = {
  datasheet: 'Паспорт производителя',
  measured: 'Измеренное значение',
  assumption: 'Предварительное инженерное допущение',
  unknown: 'Неизвестно',
}
export function specificationInfo(key: SpecificationKey) {
  if (key in NUMERIC_SPECIFICATIONS) {
    // The membership check above narrows this dictionary key at the external metadata boundary.
    const [label, term, unit, explanation, location, scale] =
      NUMERIC_SPECIFICATIONS[key as NumericSpecification]
    return { label, term, unit, explanation, location, scale }
  }
  if (key.startsWith('supportedCodes.')) {
    const code = key.slice('supportedCodes.'.length) as keyof typeof CODE_NAMES
    return {
      label: `Поддержка ${CODE_NAMES[code]}`,
      term: 'Supported symbologies',
      unit: 'поддерживается / нет / неизвестно',
      explanation: `Возможность декодировать ${CODE_NAMES[code]}. Геометрическая видимость не доказывает поддержку формата.`,
      location: 'Decoding capabilities / Supported symbologies',
      scale: 1,
    }
  }
  const descriptions = {
    supportsInverse: [
      'Поддержка инверсной маркировки',
      'Inverse / Reverse polarity',
      'Чтение светлых элементов на тёмном фоне. Требуется только для инверсных этикеток.',
      'Decoding / Inverse codes',
    ],
    supportsMulticode: [
      'Поддержка MultiCode',
      'Multiple code reading / MultiCode',
      'Одновременное чтение нескольких физических кодов в кадре, включая повторяющиеся значения. Для одиночного кода неприменимо.',
      'Decoding / Multi-code reading',
    ],
    fovTable: [
      'Карта поля зрения и чтения',
      'Field of view / Reading performance chart',
      'Сечения поля на дистанциях и минимальный модуль. Интерполяция допустима только внутри таблицы и на всей глубине кода.',
      'Optics / Reading performance chart for selected lens',
    ],
    readingMapSymbologies: [
      'Форматы карты чтения',
      'Reading chart symbologies',
      'Форматы, для которых производитель указал минимальный модуль карты. Без этого карта не заменяет отдельный PPM.',
      'Reading performance chart / Symbology conditions',
    ],
  } as const
  // Numeric and supported-code keys were handled above.
  const [label, term, explanation, location] = descriptions[key as keyof typeof descriptions]
  return {
    label,
    term,
    explanation,
    location,
    unit: key === 'fovTable' ? 'мм' : 'поддерживается / нет / неизвестно',
    scale: 1,
  }
}
export function specificationValue(
  profile: ScannerProfile | Scanner,
  key: SpecificationKey,
): number | boolean | null {
  if (key.startsWith('supportedCodes.'))
    return profile.supportedCodes[key.slice(15) as keyof typeof CODE_NAMES]
  if (key === 'supportsInverse' || key === 'supportsMulticode') return profile[key]
  if (key === 'fovTable' || key === 'readingMapSymbologies') return null
  return profile[key as NumericSpecification]
}
export function specificationSource(
  profile: ScannerProfile | Scanner,
  key: SpecificationKey,
): SpecificationSource {
  return (
    profile.specificationSources[key] ?? {
      kind:
        profile.dataSource === 'datasheet'
          ? 'datasheet'
          : profile.dataSource === 'demo'
            ? 'assumption'
            : 'unknown',
      reference: profile.datasheetReference,
    }
  )
}
