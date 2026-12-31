/** The shape of a lane's server catalog. The type makes English cover exactly the German keys. */
export const laneTexts = <const D extends Record<string, string>>(t: { de: D; en: { [K in keyof D]: string }; problems: readonly (readonly [string, string])[] }) => t;
