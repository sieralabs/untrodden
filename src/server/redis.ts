export const redisKeys = {
  puzzle: (date: string) => `day:${date}:puzzle`,
  paths: (date: string) => `day:${date}:paths`,
  first: (date: string) => `day:${date}:first`,
  user: (date: string, userId: string) => `day:${date}:user:${userId}`,
  streak: (userId: string) => `user:${userId}:streak`,
  cells: (date: string) => `day:${date}:cells`,
};
