import { reddit } from '@devvit/web/server';

export async function applyTrailFlair(
  {
    subredditName,
    username,
    streak,
    isDiscoverer,
  }: {
    subredditName: string;
    username: string;
    streak: number;
    isDiscoverer: boolean;
  },
  client: Pick<typeof reddit, 'setUserFlair'> = reddit
) {
  const streakText = `${streak}-day trail streak`;
  await client.setUserFlair({
    subredditName,
    username,
    text: isDiscoverer ? `Trail Discoverer · ${streakText}` : streakText,
  });
}
