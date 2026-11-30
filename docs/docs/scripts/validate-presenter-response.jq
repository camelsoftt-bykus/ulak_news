type == "object" and
(has("error") | not) and
(.script | type == "string" and test("\\S")) and
(.news | type == "array" and length == 8) and
all(.news[]; (.title | type == "string" and test("\\S"))) and
(.speechSegments | type == "array") and
((.speechSegments | length) == 10) and
(.speechSegments[0].type == "intro") and
all(.speechSegments[]; (.text | type == "string" and test("\\S"))) and
all(.speechSegments[1:-1][]; .type == "story") and
(.speechSegments[-1].type == "closing")
