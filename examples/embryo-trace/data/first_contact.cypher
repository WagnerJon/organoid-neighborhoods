MATCH (parent:Cell {embryo: $embryo, name: $parent})-[:DIVIDES_INTO]->(daughter:Cell)
MATCH (daughter)-[:OBSERVED_AS]->(source:Observation)-[contact:CONTACTS]-(neighbor:Observation)
MATCH (target:Cell {embryo: $embryo, name: $target})-[:DIVIDES_INTO*0..]->(relative:Cell)-[:OBSERVED_AS]->(neighbor)
WHERE daughter <> relative
  AND source.frame = neighbor.frame
  AND contact.area >= $minimum
RETURN DISTINCT daughter.name AS daughter, relative.name AS neighbor, source.frame AS frame,
       source.minutes AS minutes, contact.area AS area
ORDER BY frame, daughter, neighbor
