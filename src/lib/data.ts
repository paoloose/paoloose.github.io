// Typed access to the JSON "database" in /data. Pages import from here, never from JSON directly.
import siteJson from '../../data/site.json';
import friendsJson from '../../data/friends.json';
import neighborsJson from '../../data/neighbors.json';
import gifsJson from '../../data/gifs.json';

export interface Link { label: string; href: string; handle?: string }
export interface Img { src: string; alt: string; width?: number; height?: number }

export interface Site {
  name: string; fullName: string; handle: string; url: string; tagline: string;
  bio: string[]; location: string; timezone: string; online_since: string;
  avatar: Img; photo: Img; mascot: Img & { name: string };
  links: Link[]; nav: Link[]; interests: string[];
  pet: { name: string; species: string };
  webring?: { name: string; prev: string; random: string; next: string };
}
export interface Friend { name: string; url: string; button?: string; note?: string }
export interface Neighbor { name: string; url: string }
export interface Gif { src: string; width: number; height: number; alt: string; href?: string }

export const site = siteJson as Site;
export const friends = friendsJson as { friends: Friend[]; empty_slots: number };
export const neighbors = (neighborsJson as { neighbors: Neighbor[] }).neighbors;
export const gifs = gifsJson as { button: Gif; blinkies: Gif[]; walker: Gif; construction: Gif; new: Gif; loading: Gif };
