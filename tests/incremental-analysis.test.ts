import { describe, expect, it } from 'vitest'
import { createGeometrySelector } from '../src/engine/geometry'
import { createSceneEvaluator, evaluateScene } from '../src/engine/visibility'
import { createDefaultConfig, createScanner } from '../src/store/defaults'
import { useSceneStore } from '../src/store/sceneStore'
import { createFixtureConfig } from './fixtures/scenes'
import { sub } from '../src/engine/math'

describe('incremental scene calculations', () => {
  it('matches full calculations across scanner, obstacle, marking and criteria edits', () => {
    let config = createFixtureConfig()
    const evaluate = createSceneEvaluator()
    const check = () => expect(evaluate(config)).toEqual(evaluateScene(config))
    check()
    const before = evaluate(config)
    config = { ...config, name: 'Renamed project' }
    expect(evaluate(config)).toBe(before)
    config = {
      ...config,
      scanners: config.scanners.map((scanner, i) =>
        i
          ? scanner
          : { ...scanner, position: { ...scanner.position, x: scanner.position.x + 0.3 } },
      ),
    }
    check()
    config = {
      ...config,
      barcodes: config.barcodes.map((barcode, i) =>
        i ? barcode : { ...barcode, value: '123456789012' },
      ),
    }
    check()
    config = { ...config, criteria: { ...config.criteria, maxAngle: config.criteria.maxAngle - 5 } }
    check()
    config = {
      ...config,
      containers: {
        ...config.containers,
        items: config.containers.items.map((item, i) =>
          i ? item : { ...item, position: { ...item.position, x: item.position.x + 0.2 } },
        ),
      },
    }
    check()
    config = {
      ...config,
      stands: config.stands.map((stand, i) =>
        i ? stand : { ...stand, position: { ...stand.position, x: stand.position.x + 0.15 } },
      ),
    }
    check()
    config = { ...config, barcodes: config.barcodes.slice(1) }
    check()
    config = { ...config, scanners: config.scanners.slice(1) }
    check()
  })

  it('reuses unchanged label geometry and pair projections when one label or scanner appearance changes', () => {
    const config = createFixtureConfig()
    const geometry = createGeometrySelector()
    const evaluate = createSceneEvaluator()
    const beforeGeometry = geometry(config)
    const before = evaluate(config)
    const changed = {
      ...config,
      barcodes: config.barcodes.map((label, index) =>
        index ? label : { ...label, u: label.u + 0.02 },
      ),
    }
    const afterGeometry = geometry(changed)
    expect(afterGeometry.obstacles).toBe(beforeGeometry.obstacles)
    expect(afterGeometry.barcodes[0]).not.toBe(beforeGeometry.barcodes[0])
    expect(afterGeometry.barcodes[1]).toBe(beforeGeometry.barcodes[1])
    const after = evaluate(changed)
    expect(after).toEqual(evaluateScene(changed))
    expect(after[0]!.projectedCorners).not.toBe(before[0]!.projectedCorners)
    expect(after[1]!.projectedCorners).toBe(before[1]!.projectedCorners)
    const visual = {
      ...changed,
      scanners: changed.scanners.map((scanner, index) =>
        index
          ? scanner
          : { ...scanner, name: 'Renamed', color: '#123456', showFrustum: !scanner.showFrustum },
      ),
    }
    const visualResults = evaluate(visual)
    expect(visualResults).toEqual(evaluateScene(visual))
    expect(visualResults[0]!.projectedCorners).toBe(after[0]!.projectedCorners)
  })

  it('recomputes frame capacity and mounted positions after edits and detachment', () => {
    const initial = createFixtureConfig()
    initial.containers.items = [initial.containers.items[0]!]
    initial.barcodes = [
      { ...initial.barcodes[0]!, u: -0.15 },
      { ...structuredClone(initial.barcodes[0]!), id: 'copy', u: 0.15 },
    ]
    initial.stands = []
    const opticalPosition = { x: 0, y: 0.5, z: 1.903 }
    const bracketOffset = { x: 0, y: 0, z: -0.18 }
    const opticalOffset = { x: -0.012, y: 0, z: -0.092 }
    initial.scanners = [
      {
        ...createScanner(0),
        // Preserve the projection counterexample while keeping the arm behind its lens.
        position: sub(sub(opticalPosition, bracketOffset), opticalOffset),
        yaw: 0,
        pitch: 0,
        roll: 0,
        bracketOffset,
        opticalOffset,
        dataSource: 'datasheet',
        datasheetReference: 'test fixture',
        maxCodes: 1,
        supportsMulticode: true,
      },
    ]
    const evaluate = createSceneEvaluator()
    expect(evaluate(initial).every((pair) => pair.frameCount === 2 && !pair.eligible)).toBe(true)
    const next = {
      ...initial,
      barcodes: initial.barcodes.map((barcode, i) =>
        i ? { ...barcode, enabled: false } : barcode,
      ),
    }
    expect(evaluate(next)).toEqual(evaluateScene(next))
    expect(evaluate(next)[0]!.frameCount).toBe(1)
    expect(evaluate(next)[0]!.eligible).toBe(true)

    const store = useSceneStore.getState()
    store.load(createDefaultConfig())
    let config = useSceneStore.getState().config
    const scanner = config.scanners[0]!
    const stand = config.stands.find((item) => item.id === scanner.mountId)!
    expect(stand).toBeDefined()
    expect(evaluate(config)).toEqual(evaluateScene(config))
    useSceneStore
      .getState()
      .updateStand(stand.id, { position: { ...stand.position, x: stand.position.x + 0.2 } })
    config = useSceneStore.getState().config
    expect(evaluate(config)).toEqual(evaluateScene(config))
    useSceneStore.getState().attachScanner(scanner.id, null)
    config = useSceneStore.getState().config
    expect(config.scanners[0]!.mountId).toBeNull()
    expect(evaluate(config)).toEqual(evaluateScene(config))
  })

  it('retains unchanged validated branches when a scanner moves', () => {
    const store = useSceneStore.getState()
    store.load(createDefaultConfig())
    const before = useSceneStore.getState().config
    const scanner = before.scanners[0]!
    useSceneStore.getState().updateScanner(scanner.id, {
      position: { ...scanner.position, x: scanner.position.x + 0.1 },
    })
    const after = useSceneStore.getState().config
    expect(after.scanners[0]).not.toBe(scanner)
    expect(after.scanners[1]).toBe(before.scanners[1])
    expect(after.barcodes).toBe(before.barcodes)
    expect(after.containers).toBe(before.containers)
    expect(after.stands).toBe(before.stands)
  })
})
