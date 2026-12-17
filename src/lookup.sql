SELECT CAST(json_extract(CAST(c.v AS TEXT), '$.type') AS INTEGER),
       json_extract(CAST(u.v AS TEXT), '$.global_name'),
       json_extract(CAST(u.v AS TEXT), '$.username'),
       json_extract(CAST(u.v AS TEXT), '$.avatar')
FROM channels AS c
JOIN users AS u ON u.k = ?1
LEFT JOIN relationships AS r ON r.k = u.k
WHERE c.k = ?2
  AND CAST(json_extract(CAST(c.v AS TEXT), '$.type') AS INTEGER) IN (1, 3)
  AND COALESCE(CAST(json_extract(CAST(r.v AS TEXT), '$.type') AS INTEGER), 0) <> 2
  AND lower(COALESCE(json_extract(CAST(r.v AS TEXT), '$.user_ignored'), 0)) NOT IN ('1', 'true')
LIMIT 1
