/**
 * What a job's More menu offers, in groups and in order. The job list and the
 * job's own page draw their menus from it, in the container and on the phone,
 * so one cannot offer what the other lacks. Remove closes the last group, as
 * a menu draws no line above a delete. Plain TypeScript, so Metro and the
 * phone's tests can read it.
 */
export const JOB_ACTIONS = [
  ['edit', 'duplicate'],
  ['log', 'preview', 'check', 'dupes', 'trash', 'startOver', 'remove'],
] as const

export type JobAction = (typeof JOB_ACTIONS)[number][number]

/**
 * The groups as a menu shows them. The phone's job screen leaves out Edit,
 * since the job is edited on that very screen.
 */
export function jobActionGroups(ownPage: boolean): JobAction[][] {
  return JOB_ACTIONS.map((group) => group.filter((action) => !(ownPage && action === 'edit')))
}
