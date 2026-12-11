import type { SavedConfiguration, SceneConfig } from '../types/config'
import { evaluateScene, summarize } from './visibility'
import { configurationDiagnostics } from './diagnostics'

export function equipmentCost(config: SceneConfig) {
  const prices = [
    ...config.scanners.filter((scanner) => scanner.enabled).map((scanner) => scanner.price),
    ...config.stands.map((stand) => stand.price),
  ]
  const knownSubtotal = prices.reduce<number>((sum, price) => sum + (price ?? 0), 0)
  const unknownCount = prices.filter((price) => price === null).length
  const amounts = [
    ...config.scanners
      .filter((scanner) => scanner.enabled)
      .map((scanner) => ({
        price: scanner.price,
        currency: scanner.priceCurrency ?? config.currency,
      })),
    ...config.stands.map((stand) => ({ price: stand.price, currency: config.currency })),
  ]
  const subtotals: Record<string, number> = {}
  for (const item of amounts)
    if (item.price !== null) subtotals[item.currency] = (subtotals[item.currency] ?? 0) + item.price
  const mixedCurrencies = new Set(amounts.map((item) => item.currency)).size > 1
  return {
    currency: mixedCurrencies ? config.currency : (amounts[0]?.currency ?? config.currency),
    knownSubtotal: mixedCurrencies ? (subtotals[config.currency] ?? 0) : knownSubtotal,
    unknownCount,
    total: unknownCount || mixedCurrencies ? null : knownSubtotal,
    scannerCount: config.scanners.filter((scanner) => scanner.enabled).length,
    standCount: config.stands.length,
    subtotals,
    mixedCurrencies,
  }
}
export function labelSignature(config: SceneConfig) {
  return JSON.stringify(
    config.barcodes
      .map(({ id: _id, ...label }) => label)
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  )
}
export function compareConfigurations(variants: SavedConfiguration[]) {
  return variants.map((variant) => {
    const results = evaluateScene(variant.config)
    const ppmPairs = results.filter(
      (pair) =>
        pair.eligible &&
        pair.checks?.some((check) => check.id === 'ppm' && check.status === 'PASS'),
    )
    return {
      id: variant.id,
      name: variant.name,
      ...summarize(
        results,
        variant.config.containers.items,
        variant.config.criteria.redundancyTarget,
        variant.config.criteria.coverageMode,
      ),
      cost: equipmentCost(variant.config),
      scannerCount: variant.config.scanners.length,
      enabledScannerCount: variant.config.scanners.filter((scanner) => scanner.enabled).length,
      labelCount: variant.config.barcodes.length,
      labelSignature: labelSignature(variant.config),
      models: [...new Set(variant.config.scanners.map((scanner) => scanner.model))],
      positions: variant.config.barcodes
        .map(
          (label) =>
            `${label.containerId}: ${label.symbology} ${label.side} U${(label.u * 1000).toFixed(0)}/V${(label.v * 1000).toFixed(0)} ${label.rotation}°`,
        )
        .join('; '),
      results,
      passedLabelCount: new Set(
        results.filter((pair) => pair.eligible).map((pair) => pair.barcodeId),
      ).size,
      minimumPpm: results.some((pair) => pair.eligible)
        ? Math.min(...results.filter((pair) => pair.eligible).map((pair) => pair.pixelsPerModule))
        : null,
      opticalMargin:
        ppmPairs.length > 0
          ? Math.min(...ppmPairs.map((pair) => pair.pixelsPerModule / pair.ppmThreshold - 1))
          : null,
      unknownSpecifications: configurationDiagnostics(variant.config, results).reduce(
        (count, group) =>
          count +
          group.missing.length +
          group.unverified.length +
          Number(group.needsProfileConfirmation),
        0,
      ),
    }
  })
}
export function formatCost(cost: ReturnType<typeof equipmentCost>) {
  const number = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
  if (cost.mixedCurrencies)
    return `${
      Object.entries(cost.subtotals)
        .map(([currency, value]) => `${number(value)} ${currency}`)
        .join(' + ') || 'Нет известных цен'
    }${cost.unknownCount ? ` + ${cost.unknownCount} без цены` : ''} · разные валюты`
  const currency = Object.keys(cost.subtotals)[0] ?? cost.currency
  return cost.total === null
    ? `${number(cost.knownSubtotal)} ${currency} + ${cost.unknownCount} без цены`
    : `${number(cost.total)} ${currency}`
}
