#!/usr/bin/env python3
"""
The allowed video sources for each deployment, and the code that enforces them.

This module is imported by sync_from_bible_study.py so New River's filter runs
on every sync, and it is used standalone by filter_videos.py to clean upstream.
Keeping both in one place means the two deployments can never drift on which
sources are permitted.

Why the two lists differ: bible-study is the general study site; New River is a
church deployment that wants a tighter set plus its own sermons. That difference
is deliberate. It is also why the sync cannot be a plain mirror of docs/ — see
the filter step there.

Labels are matched against the yt-src caption on each player, which is what the
page actually shows the reader.
"""
import re

# Canonical label -> labels that mean the same channel. Three of these exist
# because the same channel was captioned inconsistently, and one because an
# ampersand got HTML-escaped on a single page. Without this, filtering by label
# would delete videos from channels that are allowed.
ALIASES = {
    "David Guzik": ["David Guzik Devotionals", "David Guzik / Enduring Word"],
    "Give Me An Answer with Stuart & Cliffe Knechtle":
        ["Give Me An Answer with Stuart &amp; Cliffe Knechtle"],
    # Truth For Life's official channel is named after Alistair Begg.
    "Alistair Begg": ["Truth For Life"],
    "FamilyLife": ["FamilyLife®", "FamilyLife&reg;"],
}

# bible-study: 28 sources (15 added Dec 2026 at Jeremy's request)
BIBLE_STUDY_ALLOW = {
    "David Guzik",
    "Spoken Gospel",
    "2BeLikeChrist",
    "Got Questions Ministries",
    "The Daily Devo",
    "BibleProject",
    "Mike Winger",
    "THE BEAT by Allen Parr",
    "Brandon Robbins",
    "Impact Video Ministries",
    "The Chosen",
    "Give Me An Answer with Stuart & Cliffe Knechtle",
    "Wes Huff",
    "Calvary Church with Skip Heitzig",
    "Ligonier Ministries",
    "Desiring God",
    "The Bible Recap",
    "Sean McDowell",
    "Testify",
    "Alistair Begg",
    "Paul David Tripp",
    "CCEF",
    "Focus on the Family",
    "FamilyLife",
    "Chip Ingram",
    "Crossway",
    "Gospel in Life",
    "Cross Examined",
    # Dec 2026: church history biographies (official channels)
    "Vision Video",
    "Billy Graham Evangelistic Association",
    "Ryan M Reeves",
}

# New River: 21 of the above (the 15 Dec 2026 additions were approved for both sites), plus its own church videos which live in
# docs/newriver-videos.json and are rendered at runtime, not filtered here.
NEW_RIVER_ALLOW = {
    "David Guzik",
    "Spoken Gospel",
    "2BeLikeChrist",
    "Got Questions Ministries",
    "BibleProject",
    "The Chosen",
    "Calvary Church with Skip Heitzig",
    "Ligonier Ministries",
    "Desiring God",
    "The Bible Recap",
    "Sean McDowell",
    "Testify",
    "Alistair Begg",
    "Paul David Tripp",
    "CCEF",
    "Focus on the Family",
    "FamilyLife",
    "Chip Ingram",
    "Crossway",
    "Gospel in Life",
    "Cross Examined",
    # Dec 2026: church history biographies (official channels)
    "Vision Video",
    "Billy Graham Evangelistic Association",
    "Ryan M Reeves",
}

# Individual videos to keep off both sites even though their channel is allowed.
# Deleting a player from the HTML is not enough on its own: the channel stays in
# the allow list, so the next sync or re-run of filter_videos.py would let it back.
# Keyed by YouTube id, with the reason, because "why was this dropped" is the
# question anyone will have later.
DROP_VIDEO_IDS = {
    "bk0fGfS9KVw": "BibleProject 'Season 7 Preview: Visual Commentary - Genesis 1' "
                   "-- a series trailer rather than teaching on the chapter",
    "s6WixiMubHo": "David Guzik 'Can Forgiveness Come Too Easily? Thoughts On the "
                   "Clancy Case - LIVE Q&A' -- current-events Q&A, no passage",
    "gEWbQn408Sk": "GotQuestions 'What is the marriage supper of the Lamb?' -- "
                   "title cites no passage (skipped in the 2026-09-29 review)",
    "4IiK3HpQUMM": "GotQuestions 'Is Donald Trump the Antichrist?' -- "
                   "current-events speculation",
    "RcnxRa4qClw": "2BeLikeChrist 'We Need Your Help!' -- a channel appeal, not teaching",
    "nm8nKMRQXgY": "The Chosen 'I Love The One' lyric video -- a music video, not teaching",
    "1_JMZNIWybs": "BibleProject 'Spirit of God' -- theme video, no passage in the title (skipped 2026-10-13; could go on the-trinity or gifts-of-the-holy-spirit)",
    "jMtE5l5YNn4": "David Guzik 'Bet Shemesh: The Ark of the Covenant Comes Home' -- Israel travel episode, no passage in the title",
    "z9BVccSFJBE": "David Guzik 'What Does The Parable of the 10 Virgins Mean? LIVE Q&A' -- live Q&A stream",
    "XB9gcC1cJGM": "Give Me an Answer 'Is Being Morally Good, Good Enough?' -- no passage",
    "xYA3RxK-p5M": "GotQuestions 'When will the Resurrection take place?' -- no passage",
    "0V-0NWObrLw": "GotQuestions 'Is the Euphrates River Drying Up a Sign of the End Times?' -- current-events speculation",
    "BvmX6D8mvB0": "GotQuestions 'Who are the Amish...' -- podcast episode",
    "BBxSYQq8eeY": "Mike Winger 'Does the Bible support me calling people names? 10 Qs' -- Q&A episode, no passage",
    "h_5xr7jrZPw": "The BEAT 'Frank Turek Answers the Charlie Kirk Conspiracy Theories' -- politics and current events",
    "0Cx1SQGZTVo": "The Chosen 'Last Watch Party Before Season 6' -- not teaching",
    "20SieZXyaa0": "The Chosen 'Season 4 Full Recap' -- not teaching",
    "uTzkFqKWEEw": "The Chosen 'My Everything' lyric video -- a music video",
    "cEpT4Yj22GA": "The Chosen 'Lady A + Boyz II Men: How Did This Song Happen?' -- behind-the-song, not teaching",
    "XcjD8A1NsV4": "GotQuestions 'A Summary of the Book of Mark' re-upload -- duplicate of COOBtFhtVZs already on mark1 (added in error 2026-10-13)",
    "Vhlo7vpzH8k": "GotQuestions 'A Summary of the Book of Luke' re-upload -- duplicate of cGBVcGPqSpI already on luke1",
    "9kJkB2ALAg0": "David Guzik 'Elah Valley: David, Goliath, & the Power of Faith' -- Israel travel episode, no passage in the title",
    "zezQ7jXxEXo": "David Guzik 'How To Lead Like Jesus' -- no passage",
    "mrEszqtYogg": "David Guzik 'Was Muhammad Prophesied In the Bible? LIVE Q&A' -- live Q&A stream, no passage",
    "dNGSFpfyfhA": "Give Me an Answer 'Do Agnostics Just Want To Have Control?' -- no passage",
    "W9rKbdgfpx0": "GotQuestions 'Is Elon Musk the Antichrist?' -- current-events speculation",
    "MUjjX5PG3N8": "GotQuestions 'Ghosts, Demons & Guardian Angels' -- no passage",
    "V1-ng3VkvKY": "GotQuestions 'Noah's Ark' -- podcast episode",
    "orCDwvy6KGw": "Mike Winger on a televised execution -- current events, no passage",
    "6S2lM461igY": "Mike Winger 'I Went To A Mosque...: 10 Qs' -- Q&A episode, no passage",
    "ZiIHadIR0qo": "The BEAT 'Heaven Is NOT What Most Christians Think' -- no passage",
    "VVqrE7azRqw": "The Chosen 'Season 6 Official Trailer' -- a trailer, not teaching",
    "7gRdqZAAwU4": "Brandon Robbins 'The Complete Guide to the Book of Acts - Day 1' -- chapters covered not stated",
    "_fP83GCQQYg": "Brandon Robbins 'The Complete Guide to the Book of Acts - Day 2' -- chapters covered not stated",
    "LTpjRBmFf8A": "Brandon Robbins 'The Complete Guide to the Book of Acts - Day 3' -- chapters covered not stated",
    "f204uLDfTPg": "2BeLikeChrist 'We Made it to Japan' -- travel update, not teaching",
    "OaSCVyt1vNM": "David Guzik 'Shiloh: The Tabernacle, Eli, and the Boy Samuel' -- Israel travel episode, no passage in the title",
    "_YkaMYubiZk": "Give Me an Answer 'Atheist Tries To Stump Us On Biblical Slavery' -- no passage",
    "wRsMdW-xMiA": "GotQuestions 'What are the 1st & 2nd resurrections?' -- no passage in the title",
    "qLDAHgaXV0g": "GotQuestions 'A Summary of the Book of John' re-upload -- john1 already has the original",
    "NqTYSG35LdA": "GotQuestions death penalty -- podcast episode",
    "ULwHwVxMZzw": "Mike Winger 'The Truth About Mormonism: 10 Qs' -- Q&A episode, no passage",
    "2zQ44zX-HGg": "Mike Winger ministry-investigation update -- current events, no passage",
    "bOTfDkLbmIg": "Mike Winger 'This is for the men' -- no passage",
    "YnHFoJr8Sog": "The BEAT 'This Bible Story Will Make You Rethink Your Next Decision' -- passage not named",
    "K3fAFvIwGpw": "The Chosen 'We're Taking You Home' -- promo, not teaching",
    "g4QGA1QFqmw": "The Chosen 'Jesus Prays in the Garden of Gethsemane' scene -- drama clip, not teaching",
    "PCT1WPvRFaE": "Wes Huff tribute to Dr. Parker -- personal, not teaching",
    "2SV0ua-tf9Y": "David Guzik 'Mount Gerizim: The Mountain of Blessing' -- Israel travel episode, no passage in the title",
    "INrY9NPe4Hs": "David Guzik 'What Makes a Great Leader? Lead Like Jesus Ep. 2' -- no passage",
    "LSEvFe5eTt0": "GotQuestions 'Should Christians celebrate Halloween?' -- no passage",
    "jG5oEt4FBMM": "GotQuestions 'Rethinking Christianity' -- podcast episode",
    "7oBj_y4jCjE": "Mike Winger theology quiz, 10 Qs Ep 83 -- not teaching",
    "hsF9ibAxJAk": "The Chosen 'Open the Well' lyric video -- a music video",
    "GQ8aIUOUsn4": "The Chosen 'Exile' lyric video -- a music video",
    "mJMkFkjcH_w": "The Chosen 'Follow Me' lyric video -- a music video",
    "5gy3fX3_3YU": "SpokenGospel 'The Living Water' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-10; could go on i-am-statements or types-of-christ)",
    "_-LQs-WSEX8": "SpokenGospel 'The Bread of Life' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-10; could go on i-am-statements or types-of-christ)",
    "KXyQD130VsA": "SpokenGospel 'The Good Shepherd' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-10; could go on i-am-statements or types-of-christ)",
    "LxGhx5jNKKA": "SpokenGospel 'The Friend of Sinners' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-10; could go on i-am-statements or types-of-christ)",
    "rhDdhHdhmwE": "SpokenGospel 'The Redeemer' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-10; could go on i-am-statements or types-of-christ)",
    "Ygog2I4ZzuY": "SpokenGospel 'The Lamb of God' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-10; could go on i-am-statements or types-of-christ)",
    "ywGHo9Ea0DY": "SpokenGospel 'The Branch' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-10; could go on i-am-statements or types-of-christ)",
    "Ee8q8_Dyrdc": "Wes Huff 'What is the name of God? Where did Jehovah come from?' -- no passage (skipped 2026-11-10; could go on names-of-god)",
    "kGzhVXRaVQc": "2BeLikeChrist 'Japan Trip Update' -- travel update, not teaching",
    "FpAKThcgPuA": "BibleProject 'Live Stream' -- a live stream",
    "Oi16wLfU0C0": "David Guzik 'Jerusalem: The Temple, the Cross, & the Resurrection' -- Israel travel episode",
    "XV2_y0FaDck": "David Guzik 'Discover God's Vision for Your Life | Lead Like Jesus Ep. 3' -- no passage",
    "YYb_dZgSTJM": "David Guzik 'How Will We Know Or See Our Relatives in Heaven? LIVE Q&A' -- Q&A stream",
    "-iPCvLJgeiw": "Give Me an Answer 'Do Atheists Create Their Own Meaning?' -- no passage",
    "Pms2Fv3UxQc": "GotQuestions 'Should a Christian Run for Political Office?' -- politics, no passage",
    "8LiUZ37_gPM": "GotQuestions post-election podcast episode -- politics",
    "Vq5UVay5AAI": "Impact Video Ministries 'I Tried 10 Bible Study Methods' -- no passage",
    "_P2ErvJnVgU": "The BEAT '8 Signs of Spiritual Abuse' -- no passage",
    "i684ouoJXj0": "The Chosen 'Judas Betrays Jesus' scene -- drama clip, not teaching",
    "r6gq-GBbWCE": "The Chosen 'Season 6, Episode 1: Global Livestream' -- not teaching",
    "aEEdQK-8HJQ": "The Chosen 'Season 5 Full Recap' -- not teaching",
    "RdrHr819rzU": "Wes Huff 'Addressing the accusations' -- personal, not teaching",
    "6eAnSMZ7sYI": "SpokenGospel 'The Son of David' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-17; could go on types-of-christ)",
    "fqyYIFXJjP0": "GotQuestions 'What is the Feast of Tabernacles?' -- no passage in the title (skipped 2026-11-24; could go on leviticus23)",
    "bnYcPUZ1WrM": "GotQuestions 'What does the Bible say about false prophets?' -- no passage",
    "rtGCY7SjX0k": "Brandon Robbins 'What Most People MISSED in The Chosen Season 6 Episode 1' -- about the show",
    "fZ71nJJVcLs": "David Guzik 'Lead Like Jesus Ep. 5' -- no passage",
    "0XqUYrmj1qA": "Give Me an Answer 'Do We Really Have A Soul?' -- no passage",
    "z-gYxoyQNBI": "SpokenGospel 'Our Priest' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-24; could go on types-of-christ)",
    "TXx-m9FfwTo": "SpokenGospel 'The Passover Lamb' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-24; could go on types-of-christ)",
    "2nR_PY3RBuQ": "SpokenGospel 'The Resurrection and the Life' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-24; could go on types-of-christ)",
    "lkA5h2SzMS0": "SpokenGospel 'The Temple' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-24; could go on types-of-christ)",
    "eMe7jK21bBY": "SpokenGospel 'The New Adam' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-24; could go on types-of-christ)",
    "mY8yXcHleag": "SpokenGospel 'The True Israel' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-24; could go on types-of-christ)",
    "R-dWbTs_sbs": "SpokenGospel 'The True Prophet' (30 Pictures of Jesus) -- no passage in the title (skipped 2026-11-24; could go on types-of-christ)",
    "BBzbhq-VaSM": "The BEAT 'What Mike Todd Just Did Should Concern EVERY Christian' -- current events",
    "Dub6b8BhM0w": "The Chosen 'Am I Too Nice to Judas?' -- behind the scenes, not teaching",
    "d7TzSZmMJ6w": "The Chosen 'Making the Crucifixion' -- behind the scenes, not teaching",
    "Ea5m4qqg-wI": "The Chosen 'TEAL TUESDAY LIVE' -- live show, not teaching",
    "rSFHnN7wByw": "Give Me an Answer 'Atheist Thinks Christianity Is Just A Story' -- no passage",
    "YopKLIoAsfs": "SpokenGospel 'What's Next for Spoken Gospel in 2027' -- channel update, not teaching",
    "5LWpqaDTyJY": "BibleProject 'Advent Visual Podcast: Peace' -- podcast, no passage",
    "zE-BRp51uzQ": "BibleProject 'Advent Visual Podcast: Joy' -- podcast, no passage",
    "HLGJX1PXvDU": "The BEAT 'Have Christians Been WRONG About Homosexuality?' -- no passage",
    "ls2uMYJXxgQ": "The BEAT '5 Things Christian Husbands Need to STOP Doing' -- no passage",
    "BBt2dI3lJIg": "GotQuestions 'How can I meditate on God's Word?' -- no passage",
    "jSCwZY2M0sc": "GotQuestions 'Is being red-pilled a biblical concept?' -- current topic, no passage",
    "KCXLH3hE2lU": "The Chosen 'It Doesn't Get Any Darker' -- behind the scenes, not teaching",
    "fFlgGGD7sxg": "The Chosen 'New Scenes + Writers Q&A LIVE' -- live show, not teaching",
    "rFmeYxLDbKc": "SpokenGospel 'New Creation | 26 of 30 Pictures of Jesus' -- no single passage",
    "e-K9uUoQBiM": "SpokenGospel 'The Suffering Servant | 27 of 30 Pictures of Jesus' -- no single passage",
    "jTrthEZEJYk": "SpokenGospel 'King of Kings | 28 of 30 Pictures of Jesus' -- no single passage",
    "wpsHaLxRXQg": "SpokenGospel 'Son of Man | 29 of 30 Pictures of Jesus' -- no single passage",
    "OlmzpPC7eAo": "SpokenGospel 'Immanuel | 30 of 30 Pictures of Jesus' -- no single passage",
    "wqxvTlo07MQ": "Give Me an Answer 'Rutgers Student Asks...Why God Is Too Weak To Stop Evil' -- no passage",
    "qNQy97SA8Ow": "David Guzik 'What Jesus' Handling of Peter Teaches Us | Lead Like Jesus Ep. 7' -- no passage",
    "GxREMnzJPy4": "Brandon Robbins 'What The Chosen Left Out About Jesus' Arrest (S6E2)' -- show commentary",
    "E10NhcfLuQY": "GotQuestions 'What is the Day of Pentecost?' -- no passage in title",
    "ZmFQD6gLD4U": "GotQuestions 'How can I know if I am hearing God, Satan, or my own thoughts?' -- no passage",
    "1CEkHw5cf9k": "2BeLikeChrist 'Japan Update and Decision' -- channel update, not teaching",
    "CvrAnS16-JA": "BibleProject 'Advent Visual Podcast: Love' -- podcast, no passage",
    "Gh88CCLvAHE": "BibleProject 'Stories You Shared and What's Ahead in 2027' -- channel update",
    "FGugkF5YTT4": "Brandon Robbins 'The Part of the Christmas Story No One Talks About' -- no passage",
    "M0S_uNu7fBs": "David Guzik 'What DID Mary Know?' -- no passage",
    "Jw8M1NJBZJs": "Give Me an Answer 'Hard Answers For Tough Questions From 3 Agnostics' -- no passage",
    "EDDdbkbi7sw": "Mike Winger with T. Russell Hunter on his arrest and lawsuit -- current events",
    "cZdIaqkGEm4": "The BEAT '5 Things Christian Wives Need to STOP Doing' -- no passage",
    "mT7ppmeQ-zc": "The Chosen 'We Need to Talk About Season 6' -- show update, not teaching",
    "eNlgR9RkaGw": "The Chosen 'Christmas Marathon' -- stream, not teaching",
    "1ncCCeYwTYc": "The Chosen 'Three Kings Christmas Episode' behind the scenes -- not teaching",
    "eSOXprN_OUc": "GotQuestions 'What is general revelation and special revelation?' -- about revelation as a doctrine, not the Book of Revelation (was on revelation1; dropped 2026-12-22)",
    "5no3vaEmMVM": "CCEF 'Rooted in Christ, Growing for the Church' -- conference promo",
    "3Y2F6r_EhAE": "CCEF 'MAC 101 Virtual Session' -- course session",
    "h0qVGN4SMAw": "Skip Heitzig LIVE Sunday 11 AM service, Youth Takeover -- full service",
    "zJQlrcaw4yc": "Skip Heitzig LIVE Sunday 9 AM service, Youth Takeover -- full service",
    "dFwIzKubx0Y": "Skip Heitzig 11 PM Christmas Eve Candlelight Service -- full service",
    "SeqvvAWyQ9w": "Chip Ingram 'Navigating Life with Adult Children' Session 6 -- series session, no passage",
    "m8nOREaiapQ": "Crossway 'Resist Despair in a Secular Culture' -- video of a rejected article",
    "UKmLVOPnJJ8": "Crossway 'How Do We Know We've Experienced True Repentance?' -- no passage",
    "16afArS2NFw": "Crossway 'The Importance of History...' -- video of a rejected article",
    "5lme-pEV6jI": "Desiring God 'Work to Give, Not Just to Get' -- no passage",
    "67gft_x_bsg": "Desiring God Solid Joys devotional, January 2 -- daily devotional",
    "9ijEEplLpWo": "Desiring God 'Work Hard, Trust God' -- no passage",
    "ITA5obo3rFs": "Ligonier 'The Fullness of Time: Ultimately' -- no passage in title",
    "8cz353A5bb0": "Ligonier Michael Reeves 'The Golden Chain of Redemption' -- no passage in title",
    "fj8MBk7xAv4": "Ligonier 'Conversation: Faith in the Real World' -- panel",
    "Zu3mFQq_jUw": "Paul David Tripp 'Idolatrous Prayer' -- no passage",
    "gOh9EFP20xw": "Sean McDowell, Craig Evans tests a P66 replica -- no passage",
    "DkkGmrgi-G8": "Sean McDowell 'The Most Debated Prophecy in the Bible' -- no passage in title",
    "Dc7V3krfse0": "Testify 'Did Luke Get Jewish Law Wrong in the Christmas Story?' -- no passage in title",
    "tVjGtd-d-ZU": "Testify 'Does this one question destroy every apologetic argument?' -- no passage",
    "C7H4nnWCXig": "Testify 'A Fulfilled Bible Prophecy...' -- no passage in title",
    "HxD2k-TjFP4": "Testify 'King David Wasn't a Myth' -- archaeology, no passage",
    "m9kc9f4y_lw": "Testify on Eastern Orthodox icon veneration -- debate topic",
    "7m3mrM8Baxs": "Testify on the Pastoral Epistles as forgeries -- authorship debate",
    "AVFX2fwhIA0": "Testify 'Before You Submit to Rome Because of Miracles' -- debate topic",
    "Jv4Z2hmc_zw": "Testify on Mary's immaculate conception -- debate topic",
    "2I6pdlNJmUE": "The Bible Recap 'Prep Episode 1: How to Read the Bible' -- intro episode",
    "-iFhsIAF_08": "The Chosen 'Wrapping Our Final Season' -- behind the scenes",
    "DnJYad-uwpU": "Truth For Life 'The Partial Kingdom: God's People, Part Two' -- no passage in title",
    "AG6VbaI_Jic": "Truth For Life 'The Partial Kingdom: God's Rule and Blessing' -- no passage in title",
    "n2lCouKxg-0": "Truth For Life 'The Lamb of God' -- no passage in title",
    "wdQIIvaKmng": "Truth For Life 'The Promised Kingdom, Part Two' -- no passage in title",
    "VCc49LL6-L0": "Truth For Life 'The Promised Kingdom, Part One' -- no passage in title",
    "zk5D_rNQ-GE": "Truth For Life 'The Perished Kingdom' -- no passage in title",
    "qrYIb8CkMZ0": "Truth For Life 'Above All Things' -- no passage in title",
    "i1Awuu7d5l4": "Truth For Life 'The Bible: An Overview' -- no passage in title",
}

FACADE_OPEN = '<div class="yt-facade"'


def canonical(label):
    """Fold an alias onto the label the site should be using."""
    label = label.strip()
    for good, bad in ALIASES.items():
        if label == good or label in bad:
            return good
    return label


def div_end(text, open_pos):
    """Index just past the </div> that closes the <div> at open_pos."""
    depth = 0
    for m in re.finditer(r"<div\b|</div>", text[open_pos:]):
        depth += 1 if m.group(0).startswith("<div") else -1
        if depth == 0:
            return open_pos + m.end()
    raise ValueError("unbalanced <div> while scanning a player")


def players(text):
    """Yield (start, end, video_id, canonical_label) for each player."""
    for m in re.finditer(re.escape(FACADE_OPEN), text):
        start = m.start()
        try:
            end = div_end(text, start)
        except ValueError:
            continue
        block = text[start:end]
        vid = re.search(r"loadYT\(this,'([^']+)'", block)
        src = re.search(r'class="yt-src"[^>]*>([^<]*)</span>', block)
        yield start, end, (vid.group(1) if vid else None), \
            canonical(src.group(1) if src else "?")


def apply_filter(text, allow, drop_ids=()):
    """Remove players whose channel is not allowed, or whose id is dropped.
    DROP_VIDEO_IDS always applies; drop_ids adds to it, which is how
    filter_videos.py passes the Shorts it found. Also rewrites alias labels to
    their canonical form so the page and the filter agree.
    Returns (new_text, removed_count, relabelled_count)."""
    drop_ids = set(drop_ids) | set(DROP_VIDEO_IDS)
    removed = relabelled = 0
    # right to left so earlier offsets stay valid
    for start, end, vid, label in sorted(players(text), reverse=True):
        if label not in allow or (vid and vid in drop_ids):
            text = text[:start] + text[end:]
            removed += 1
            continue
        block = text[start:end]
        raw = re.search(r'(class="yt-src"[^>]*>)([^<]*)(</span>)', block)
        if raw and raw.group(2).strip() != label:
            fixed = block[:raw.start(2)] + label + block[raw.end(2):]
            text = text[:start] + fixed + text[end:]
            relabelled += 1
    return text, removed, relabelled


def strip_empty_videos_tab(text):
    """If no players remain, drop the Videos tab rather than leaving an empty
    pane. Returns (new_text, True) if the tab was removed."""
    pane = re.search(
        r'\s*<div class="tab-content" id="tab-videos">.*?</div>\s*(?=<div class="tab-content"|</div>)',
        text, re.S)
    if not pane:
        return text, False
    if FACADE_OPEN in pane.group(0):
        return text, False
    text = text[:pane.start()] + "\n" + text[pane.end():]
    text = re.sub(
        r'\s*<div class="study-tab" data-tab="videos">Videos</div>', "", text, count=1)
    return text, True


EMPTY_GROUP = re.compile(
    r'\n?[ \t]*<h3>Videos</h3>\s*<div class="video-grid">\s*</div>[ \t]*'
    r'|\n?[ \t]*<div class="section-block">\s*<h2>Video Resources</h2>\s*</div>[ \t]*')


def strip_empty_video_groups(text):
    """On study pages, drop a "Videos" heading whose grid has no players left
    (and a life page's "Video Resources" block with none), so a filtered
    section does not show a bare heading. Returns (new_text, groups_removed)."""
    return EMPTY_GROUP.subn("", text)
