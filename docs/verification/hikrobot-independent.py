"""Независимая фронтальная оценка. Только Python stdlib, без кода и данных Scanlab.

Запуск: python3 docs/verification/hikrobot-independent.py
Расстояния и размеры ниже в мм. Допущение: камера смотрит перпендикулярно
боковой плоскости, этикетки в одной плоскости, без дисторсии и перекрытий.
PPM >= 2 — инженерный ориентир, не паспортный критерий считывателя.
Источники и все ограничения приведены в hikrobot-recheck-2026-12-11.md.
"""
import json
import math

LABEL_COUNT = 3
LEVEL_STEP = 720.0
BAR_HEIGHT = 35.0
MODULE = 80.0 / 95.0
LABEL_WIDTH = MODULE * (95 + 11 + 7)
SPAN = (LABEL_COUNT - 1) * LEVEL_STEP + BAR_HEIGHT
THRESHOLD = 2.0

# Паспортные данные, введённые независимо от каталога Scanlab.
RASTER_5200 = (5440, 3648)
PITCH_5200_MM = 2.4 / 1000
SENSOR_5200 = tuple(px * PITCH_5200_MM for px in RASTER_5200)
# ID3016XM, объектив 12 мм: строки Detection Range при 1000/2000 мм.
TABLE_3016 = ((1000.0, 406.9, 298.9), (2000.0, 813.8, 597.8))


def field_3016(distance):
    a, b = TABLE_3016
    if not a[0] <= distance <= b[0]:
        raise ValueError('Вне использованного паспортного интервала, экстраполяция запрещена')
    fraction = (distance - a[0]) / (b[0] - a[0])
    return tuple(a[i] + fraction * (b[i] - a[i]) for i in (1, 2))


def frontal(model, distance, portrait):
    if model == 'ID5200M + кандидат 12 мм':
        field = tuple(distance * size / 12 for size in SENSOR_5200)
        raster = RASTER_5200
    else:
        field = field_3016(distance)
        raster = (1408, 1024)
    width, height = field[::-1] if portrait else field
    horizontal_px, vertical_px = raster[::-1] if portrait else raster
    per_camera = min(LABEL_COUNT, max(0, 1 + math.floor((height - BAR_HEIGHT) / LEVEL_STEP)))
    if width < LABEL_WIDTH:
        per_camera = 0
    ppm = horizontal_px * MODULE / width
    return {
        'model': model, 'distance_mm': distance, 'roll_degrees': 90 if portrait else 0,
        'field_horizontal_mm': width, 'field_vertical_mm': height,
        'ppm_frontal': ppm, 'code_height_px': vertical_px * BAR_HEIGHT / height,
        'max_levels_in_one_frame': per_camera,
        'cameras_two_sides_by_geometry': 2 * math.ceil(LABEL_COUNT / per_camera) if per_camera else None,
        'ppm_at_least_2': ppm >= THRESHOLD,
        'eligible_hardware': None,
    }


results = [
    frontal('ID5200M + кандидат 12 мм', 1750, False),
    frontal('ID5200M + кандидат 12 мм', 1750, True),
    frontal('ID3016XM, 12 мм', 1750, False),
    frontal('ID3016XM, 12 мм', 1950, True),
    frontal('ID3016XM, 12 мм', 1200, False),
]
limits = {
    '5200_portrait_distance_min_for_3_levels_mm': SPAN * 12 / SENSOR_5200[0],
    '5200_portrait_distance_min_for_3_levels_plus_100mm_each_end_mm': (SPAN + 200) * 12 / SENSOR_5200[0],
    '5200_distance_max_for_ppm2_mm': 12 * MODULE / (PITCH_5200_MM * THRESHOLD),
    '3016_portrait_distance_min_for_2_levels_mm': (LEVEL_STEP + BAR_HEIGHT) / 0.4069,
    '3016_portrait_distance_max_for_ppm2_mm': 1024 * MODULE / (0.2989 * THRESHOLD),
    '3016_landscape_distance_max_for_ppm2_mm': 1408 * MODULE / (0.4069 * THRESHOLD),
}
assert math.isclose(SPAN, 1475)
assert math.isclose(SENSOR_5200[0], 13.056)
assert math.isclose(results[1]['field_vertical_mm'], 1904)
assert results[1]['cameras_two_sides_by_geometry'] == 2
assert results[3]['cameras_two_sides_by_geometry'] == 4 and not results[3]['ppm_at_least_2']
assert results[4]['cameras_two_sides_by_geometry'] == 6 and results[4]['ppm_at_least_2']
assert limits['3016_portrait_distance_min_for_2_levels_mm'] > limits['3016_portrait_distance_max_for_ppm2_mm']
print(json.dumps({
    'units': 'mm; pixel size converted from micrometers',
    'method': 'Независимая фронтальная pinhole-оценка и линейная интерполяция паспортной таблицы; без Scanlab',
    'module_mm': MODULE, 'label_width_with_quiet_zones_mm': LABEL_WIDTH,
    'three_label_span_mm': SPAN, 'engineering_ppm_reference': THRESHOLD,
    'limits': limits, 'results': results,
}, ensure_ascii=False, indent=2))
