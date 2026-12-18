import re

from rest_framework.renderers import JSONRenderer


def camel(s):
    return re.sub(r"_([a-z])", lambda m: m.group(1).upper(), s)


def transform(value):
    if isinstance(value, dict):
        return {camel(str(k)): transform(v) for k, v in value.items()}
    if isinstance(value, list):
        return [transform(v) for v in value]
    return value


class CamelCaseJSONRenderer(JSONRenderer):
    def render(self, data, accepted_media_type=None, renderer_context=None):
        return super().render(transform(data), accepted_media_type, renderer_context)
