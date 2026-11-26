// Typed access to the JSON "database" in /data. Pages import from here, never from JSON directly.
import siteJson from '../../data/site.json';
import statusJson from '../../data/status.json';
import friendsJson from '../../data/friends.json';
import neighborsJson from '../../data/neighbors.json';
import guestbookJson from '../../data/guestbook.json';
import updatesJson from '../../data/updates.json';
import galleryJson from '../../data/gallery.json';
import gifsJson from '../../data/gifs.json';

export interface Link { label: string; href: string; handle?: string }
export interface Img { src: string; alt: string; width?: number; height?: number }

export interface Site {
  name: string; fullName: string; handle: string; url: string; tagline: string;
  bio: string[]; location: string; timezone: string; online_since: string;
  avatar: Img; photo: Img; mascot: Img & { name: string };
  links: Link[]; nav: Link[]; interests: string[];
}
export interface Status {
  updated: string;
  mood: { emoji: string; text: string };
  currently: string;
  now_playing: { title: string; artist: string; url: string; note?: string };
}
export interface Friend { name: string; url: string; button?: string; note?: string }
export interface Neighbor { name: string; url: string }
export interface GuestEntry { name: string; date: string; message: string; url?: string }
export interface Update { date: string; text: string }
export interface Photo { src: string; width: number; height: number; alt: string; caption?: string; date?: string }
export interface Gif { src: string; width: number; height: number; alt: string; href?: string }

export const site = siteJson as Site;
export const status = statusJson as Status;
export const friends = friendsJson as { friends: Friend[]; empty_slots: number };
export const neighbors = (neighborsJson as { neighbors: Neighbor[] }).neighbors;
export const guestbook = guestbookJson as { provider_url: string; entries: GuestEntry[] };
export const updates = (updatesJson as { updates: Update[] }).updates;
export const gallery = (galleryJson as { photos: Photo[] }).photos;
export const gifs = gifsJson as { button: Gif; blinkies: Gif[]; walker: Gif; construction: Gif; new: Gif; loading: Gif };

/** "3 days ago" style, relative to build time. */
export function ago(date: string, now = new Date()): string {
  const days = Math.floor((now.getTime() - new Date(date + 'T12:00:00').getTime()) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  return months < 12 ? `${months} month${months > 1 ? 's' : ''} ago` : `${Math.floor(months / 12)}y ago`;
}

export const fmtDate = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
