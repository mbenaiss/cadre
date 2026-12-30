// Name of the running bundle, « index-BPJkxH-9.js »: it changes with every build.
export const BUNDLE = import.meta.url.split('/').pop().split('?')[0];
export const bundleOf = (html) => (/<script[^>]+src="[^"]*\/(index-[\w-]+\.js)"/.exec(html) || [])[1] || '';
