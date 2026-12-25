import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { i18n, type MessageDescriptor } from '@lingui/core';

export const appMetaTags = (title?: MessageDescriptor) => {
  const description =
    'CyntrolX Sign: send documents for electronic signature and keep the evidence. Every completed document carries a tamper-evident seal and a full audit trail.';

  return [
    {
      title: title ? `${i18n._(title)} - CyntrolX Sign` : 'CyntrolX Sign',
    },
    {
      name: 'description',
      content: description,
    },
    {
      name: 'author',
      content: 'CyntrolX',
    },
    {
      // A signing workspace has nothing to offer a crawler.
      name: 'robots',
      content: 'noindex, nofollow',
    },
    {
      property: 'og:title',
      content: 'CyntrolX Sign',
    },
    {
      property: 'og:description',
      content: description,
    },
    {
      property: 'og:image',
      content: `${NEXT_PUBLIC_WEBAPP_URL()}/opengraph-image.jpg`,
    },
    {
      property: 'og:type',
      content: 'website',
    },
    {
      name: 'twitter:card',
      content: 'summary_large_image',
    },
    {
      name: 'twitter:description',
      content: description,
    },
    {
      name: 'twitter:image',
      content: `${NEXT_PUBLIC_WEBAPP_URL()}/opengraph-image.jpg`,
    },
  ];
};
