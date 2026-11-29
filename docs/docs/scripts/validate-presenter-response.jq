type == "object" and
(has("error") | not) and
(.script | type == "string" and length > 0) and
(.news | type == "array" and length == 8) and
all(.news[]; (.title | type == "string" and length > 0) and (.link | type == "string" and startswith("https://"))) and
(([.news[].link] | unique | length) == 8) and
(([.news[].title] | unique | length) == 8) and
(.speechSegments | type == "array") and
((.speechSegments | length) == 10) and
(.speechSegments[0].type == "intro") and
all(.speechSegments[]; (.text | type == "string" and length > 0)) and
all(.speechSegments[1:-1][]; .type == "story") and
(.speechSegments[-1].type == "closing")
