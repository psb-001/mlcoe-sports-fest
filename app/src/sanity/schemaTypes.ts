import { defineField, defineType } from 'sanity';

/* Studio schemas — these define the dashboard forms editors see at
   /studio. Field names here must match the GROQ projections in
   client.ts. Keep the sport list in sync with SPORT_ORDER in
   src/data/fixtures.ts. */

export const galleryPhotoType = defineType({
  name: 'galleryPhoto',
  title: 'Gallery photo',
  type: 'document',
  fields: [
    defineField({
      name: 'title',
      title: 'Caption',
      type: 'string',
      description: 'Short caption shown under the photo, e.g. "Football final, 2026".',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'image',
      title: 'Photo',
      type: 'image',
      options: { hotspot: true },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'sport',
      title: 'Sport',
      type: 'string',
      options: {
        list: ['Cricket', 'Football', 'Volleyball', 'Kabaddi', 'Kho-Kho', 'Badminton', 'Table Tennis', 'Chess'],
      },
    }),
    defineField({
      name: 'year',
      title: 'Year',
      type: 'string',
      description: 'e.g. 2026',
    }),
    defineField({
      name: 'alt',
      title: 'Photo description (accessibility)',
      type: 'string',
      description: 'Describe the photo for screen readers. Leave blank to reuse the caption.',
    }),
    defineField({
      name: 'order',
      title: 'Display order',
      type: 'number',
      description: 'Lower numbers appear first. Leave blank to order by date added.',
    }),
  ],
  preview: {
    select: { title: 'title', media: 'image' },
  },
});

export const volunteerType = defineType({
  name: 'volunteer',
  title: 'Volunteer / crew member',
  type: 'document',
  fields: [
    defineField({
      name: 'name',
      title: 'Name',
      type: 'string',
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'group',
      title: 'Group on the Volunteers page',
      type: 'string',
      options: {
        list: [
          { title: 'Principal', value: 'principal' },
          { title: 'Sports coordinator', value: 'coordinator' },
          { title: 'Student volunteer', value: 'student' },
        ],
      },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: 'role',
      title: 'Role',
      type: 'string',
      description: 'e.g. Ground crew, Score desk, Help desk, Logistics.',
    }),
    defineField({
      name: 'image',
      title: 'Photo',
      type: 'image',
      options: { hotspot: true },
      description: 'Optional — shown as a circular avatar. Without a photo, initials are shown.',
    }),
    defineField({
      name: 'phone',
      title: 'Phone (student volunteers only)',
      type: 'string',
      description:
        'Shown publicly on the website — anyone can see it. Leave blank unless the volunteer agrees to publish their number.',
    }),
    defineField({
      name: 'order',
      title: 'Display order',
      type: 'number',
      description: 'Lower numbers appear first within the group.',
    }),
  ],
  preview: {
    select: { title: 'name', subtitle: 'role', media: 'image' },
  },
});

export const schemaTypes = [galleryPhotoType, volunteerType];
