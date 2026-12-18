import re

from rest_framework.parsers import JSONParser


def snake(s):
    return re.sub(r"([A-Z])", lambda m: "_" + m.group(1).lower(), s)


def transform(v):
    if isinstance(v, dict):
        return {snake(str(k)): transform(x) for k, x in v.items()}
    if isinstance(v, list):
        return [transform(x) for x in v]
    return v


class CamelCaseJSONParser(JSONParser):
    def parse(self, stream, media_type=None, parser_context=None):
        return transform(super().parse(stream, media_type, parser_context))
