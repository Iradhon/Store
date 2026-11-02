import { HttpError } from './errors.js'

export function routeParam(value: string | string[] | undefined, label = 'id') {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError(400, 'INVALID_ROUTE_PARAMETER', `The ${label} is invalid.`)
  }
  return value
}
