import test from "node:test";
import assert from "node:assert/strict";

import { ActivityFeed } from "../ActivityFeed.js";

const BLOG_URL = "https://blog.example.com/feed.xml";
const SOCIAL_URL = "https://social.example.com/feed.xml";

function getItem(slug, pubDate) {
	return {
		title: `Title ${slug}`,
		link: `https://example.com/${slug}/`,
		guid: { "#text": slug },
		description: `<p>Content ${slug}</p>`,
		"dc:creator": "Test Author",
		pubDate,
	};
}

function getFeed() {
	let feed = new ActivityFeed();
	feed.addSource("rss", "Blog", BLOG_URL);
	feed.addSource("rss", "Social", SOCIAL_URL);

	// Overrides replace network requests and throw on any URL that isn’t stubbed.
	feed.importer.addDataOverride("rss", BLOG_URL, {
		rss: { channel: { item: [
			getItem("oldest", "Thu, 01 Jan 2026 12:00:00 GMT"),
			getItem("newest", "Sat, 03 Jan 2026 12:00:00 GMT"),
		] } }
	});
	feed.importer.addDataOverride("rss", SOCIAL_URL, {
		rss: { channel: { item: getItem("middle", "Fri, 02 Jan 2026 12:00:00 GMT") } }
	});

	return feed;
}

test("getEntries merges sources, newest first", async () => {
	let entries = await getFeed().getEntries();

	assert.deepEqual(entries.map(({ sourceLabel, title }) => [sourceLabel, title]), [
		["Blog", "Title newest"],
		["Social", "Title middle"],
		["Blog", "Title oldest"],
	]);
});

test("toRssFeed outputs channel metadata and items", async () => {
	let xml = await getFeed().toRssFeed({
		title: "Test Feed",
		subtitle: "Test Subtitle",
		language: "en",
		url: {
			home: "https://example.com/",
			feed: "https://example.com/feed.xml",
		},
	});

	assert.ok(xml.startsWith(`<?xml version="1.0" encoding="utf-8"?>`));
	assert.ok(xml.includes("<title>Test Feed</title>"));
	assert.ok(xml.includes("<description>Test Subtitle</description>"));
	assert.ok(xml.includes("<language>en</language>"));
	assert.ok(xml.includes("<link>https://example.com/</link>"));
	assert.ok(xml.includes(`<atom:link href="https://example.com/feed.xml" rel="self"`));

	assert.equal(xml.match(/<item>/g).length, 3);
	assert.ok(xml.includes("<title>Blog: Title newest</title>"));
	assert.ok(xml.includes("<link>https://example.com/newest/</link>"));
	assert.ok(xml.includes("<![CDATA[<p>Content newest</p>]]>"));
	assert.ok(xml.includes("<dc:creator>Test Author</dc:creator>"));
});

test("pubDate uses a numeric offset and keeps the same instant", async () => {
	let xml = await getFeed().toRssFeed({ url: "https://example.com/" });
	let [, pubDate] = xml.match(/<pubDate>(.*?)<\/pubDate>/);

	assert.match(pubDate, / [+-]\d{4}$/);
	assert.equal(new Date(pubDate).toISOString(), "2026-01-03T12:00:00.000Z");
});

test("multiple authors are output without a separator", async () => {
	let feed = new ActivityFeed();
	feed.addSource("rss", "Blog", BLOG_URL);
	feed.importer.addDataOverride("rss", BLOG_URL, {
		rss: { channel: { item: {
			...getItem("shared", "Thu, 01 Jan 2026 12:00:00 GMT"),
			"dc:creator": ["First Author", "Second Author"],
		} } }
	});

	let xml = await feed.toRssFeed({ url: "https://example.com/" });

	assert.match(xml, /<dc:creator>First Author<\/dc:creator>\s*<dc:creator>Second Author<\/dc:creator>/);
});

test("a string url is used for both the home and feed links", async () => {
	let xml = await new ActivityFeed().toRssFeed({ url: "https://example.com/" });

	assert.ok(xml.includes("<link>https://example.com/</link>"));
	assert.ok(xml.includes(`<atom:link href="https://example.com/" rel="self"`));
	assert.ok(!xml.includes("<item>"));
});

test("addSource does not request comments", () => {
	let feed = new ActivityFeed();
	feed.addSource("youtubeUser", "YouTube", "UCskGTioqrMBcw8pd14_334A");
	feed.addSource("bluesky", "Bluesky", "example.com");
	feed.addSource("jsonfeed", "JSON Feed", "https://example.com/feed.json");

	assert.deepEqual(feed.importer.getSources().map(source => Boolean(source.shouldIncludeComments())), [false, false, false]);
});

test("addSource throws on an unknown type", () => {
	assert.throws(() => new ActivityFeed().addSource("unknown", "Label", BLOG_URL), /not a supported type/);
});
