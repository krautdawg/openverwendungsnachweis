import { z } from 'zod';

type Bare<T> = T extends z.ZodDefault<infer I> | z.ZodPrefault<infer I> | z.ZodOptional<infer I> ? Bare<I> : T extends z.ZodNullable<infer I> ? z.ZodNullable<Bare<I>> : T;
type PatchShape<S extends z.ZodRawShape> = { [K in keyof S]: z.ZodOptional<Bare<S[K]>> };

/** The schema without anything that fills in a value for an absent field. Rules attached to a removed wrapper move inwards. */
function withoutDefault(schema: z.ZodType): z.ZodType {
  if (schema._zod.optin !== 'defaulted') return schema;
  let bare: z.ZodType;
  if (schema instanceof z.ZodPipe) bare = z.pipe(withoutDefault(schema.def.in as z.ZodType), schema.def.out as z.ZodType);
  else if (schema instanceof z.ZodNullable) bare = withoutDefault(schema.def.innerType as z.ZodType).nullable();
  else if (schema instanceof z.ZodDefault || schema instanceof z.ZodPrefault || schema instanceof z.ZodOptional) bare = withoutDefault(schema.def.innerType as z.ZodType);
  else return schema;
  return schema.def.checks?.length ? bare.check(...(schema.def.checks as z.core.$ZodCheck<unknown>[])) : bare;
}

/**
 * PATCH schema of an input schema: every field optional, and a field that was not sent stays absent. `.partial()` alone
 * would still apply defaults and so overwrite stored values nobody meant to change.
 */
export function patchOf<S extends z.ZodRawShape, C extends z.core.$ZodObjectConfig>(input: z.ZodObject<S, C>) {
  const shape = Object.fromEntries(Object.entries(input.shape).map(([key, field]) => [key, withoutDefault(field as z.ZodType).optional()]));
  return input.extend(shape) as unknown as z.ZodObject<PatchShape<S>, C>;
}
