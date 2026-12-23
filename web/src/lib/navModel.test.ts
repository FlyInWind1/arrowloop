import { describe, expect, it } from 'vitest'

import { barDestinations, onDestination, settingsHead, sidebarDestinations } from './navModel'
import { parsePins } from './navPins'

const none = { dashboard: false, targets: false, instances: false, anomalies: false }
const all = { dashboard: false, targets: true, instances: true, anomalies: true }
const to = (list: { to: string }[]) => list.map((d) => d.to)

describe('the navigation', () => {
  it('puts Anomalies beside Conflicts while the notes are on', () => {
    expect(to(sidebarDestinations({ dashboard: false, targets: false, instances: false, anomalies: true }))).toEqual([
      '/jobs',
      '/conflicts',
      '/anomalies',
      '/trash',
      '/history',
      '/settings',
    ])
  })

  it('leaves Anomalies out everywhere while the notes are off', () => {
    expect(to(sidebarDestinations(none))).toEqual(['/jobs', '/conflicts', '/trash', '/history', '/settings'])
    expect(to(settingsHead(none))).toEqual(['/trash'])
  })

  it('adds pinned Targets and Instances to the rail before Settings', () => {
    expect(to(sidebarDestinations(all))).toEqual([
      '/jobs',
      '/conflicts',
      '/anomalies',
      '/trash',
      '/history',
      '/targets',
      '/instances',
      '/settings',
    ])
  })

  it('keeps Instances out of the rail until it is pinned', () => {
    expect(to(sidebarDestinations({ ...all, instances: false }))).not.toContain('/instances')
  })

  it('gives the bar its places without Settings, which the gear opens', () => {
    expect(to(barDestinations(all))).toEqual(['/jobs', '/conflicts', '/history'])
    expect(to(barDestinations({ ...all, dashboard: true }))).toEqual(['/dashboard', '/jobs', '/conflicts', '/history'])
  })

  it('starts the settings of a narrow window with the findings and the trash', () => {
    expect(to(settingsHead(all))).toEqual(['/anomalies', '/trash'])
  })

  it('puts the Overview first in the rail while it is pinned and Jobs otherwise', () => {
    expect(to(sidebarDestinations({ ...all, dashboard: true }))[0]).toBe('/dashboard')
    expect(to(sidebarDestinations(all))[0]).toBe('/jobs')
    expect(to(sidebarDestinations(all))).not.toContain('/dashboard')
  })

  it('counts a page below a place as that place', () => {
    const [jobs] = sidebarDestinations(none)
    expect(onDestination('/jobs/photos', jobs!)).toBe(true)
    expect(onDestination('/jobsite', jobs!)).toBe(false)
  })

  it('shows the Overview until somebody hides it', () => {
    expect(parsePins('').dashboard).toBe(true)
  })

  it('reads stored pins and falls back for anything else', () => {
    expect(parsePins('{"targets":"yes","anomalies":true}')).toEqual({ dashboard: true, targets: false, instances: false })
    expect(parsePins('{"targets":true}')).toEqual({ dashboard: true, targets: true, instances: false })
    expect(parsePins('{"instances":true}')).toEqual({ dashboard: true, targets: false, instances: true })
    expect(parsePins('{"dashboard":false}')).toEqual({ dashboard: false, targets: false, instances: false })
    expect(parsePins('not json')).toEqual({ dashboard: true, targets: false, instances: false })
  })
})
