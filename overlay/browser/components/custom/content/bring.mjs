/* Brings favourites and history over from the other browsers on this computer. Nothing changes there. */

const lazy = {}
ChromeUtils.defineESModuleGetters(lazy, {
  MigrationUtils: 'resource:///modules/MigrationUtils.sys.mjs',
})

const WANTED = ['BOOKMARKS', 'HISTORY']

/** One entry for each person who uses this browser: { name, person, image, bring }. */
async function peopleOf(key, names) {
  const { MigrationUtils } = lazy
  const migrator = await MigrationUtils.getMigrator(key)
  if (!migrator?.enabled || !(await migrator.hasPermissions())) return []

  const { displayNameL10nID, brandImage } = migrator.constructor
  const [name, used, people] = await Promise.all([names.formatValue(displayNameL10nID), migrator.getLastUsedDate(), migrator.getSourceProfiles()])
  const entries = await Promise.all(
    (people ?? [null]).map(async person => {
      const has = await migrator.getMigrateData(person)
      const kinds = WANTED.reduce((sum, kind) => sum | (has & MigrationUtils.resourceTypes[kind]), 0)
      return kinds && { name, used, image: brandImage, person: people?.length > 1 ? person.name : '', bring: () => bring(migrator, kinds, person) }
    }),
  )
  return entries.filter(Boolean)
}

/** How many favourites and visited pages came over. */
async function bring(migrator, kinds, person) {
  await migrator.migrate(kinds, false, person)
  const count = what => lazy.MigrationUtils.getImportedCount(what)
  return { favourites: count('bookmarks'), visited: count('history') }
}

/** The browsers that have something for us, the one that was used last first. */
export async function otherBrowsers() {
  const names = new Localization(['branding/brand.ftl', 'browser/migrationWizard.ftl'])
  const found = await Promise.all(
    lazy.MigrationUtils.availableMigratorKeys.map(key =>
      peopleOf(key, names).catch(error => {
        console.error(error)
        return []
      }),
    ),
  )
  return found.flat().sort((a, b) => b.used - a.used)
}
