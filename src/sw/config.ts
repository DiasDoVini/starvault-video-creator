/** The switch for working offline. If a bad worker is ever published, set this to false and publish again: every browser that comes back
 * gets a worker that erases the saved copies of the site, removes itself and leaves the projects alone. */
export const OFFLINE = true
