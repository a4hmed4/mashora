from pathlib import Path
p = Path("Backend/lawyers/models.py")
s = p.read_text()
old = """     is_active = models.BooleanField(default=True, db_index=True)
     created_at = models.DateTimeField(auto_now_add=True)
     updated_at = models.DateTimeField(auto_now=True)

     class Meta:
         ordering = ("-created_at", "-id")"""
new = """     is_active = models.BooleanField(default=True, db_index=True)
     created_at = models.DateTimeField(auto_now_add=True)
     updated_at = models.DateTimeField(auto_now=True)
     views_count = models.PositiveIntegerField(default=0, db_index=True)
     consultations_count = models.PositiveIntegerField(default=0)

     class Meta:
         ordering = ("-created_at", "-id")"""
assert old in s, "anchor not found"
p.write_text(s.replace(old, new))
print("OK models.py updated")
