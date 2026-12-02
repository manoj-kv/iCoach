from langchain_classic.embeddings import CacheBackedEmbeddings
from langchain_classic.storage import LocalFileStore
from langchain_community.embeddings import HuggingFaceEmbeddings

# 1. Initialize your local HuggingFace embedding model (all-MiniLM-L6-v2)
underlying_embeddings = HuggingFaceEmbeddings(
    model_name="all-MiniLM-L6-v2"
)

# 2. Set up a local file store directory to cache your embeddings
store = LocalFileStore("./vector_cache/")

# 3. Wrap them with CacheBackedEmbeddings
embedded_model = CacheBackedEmbeddings.from_bytes_store(
    underlying_embeddings,
    store,
    namespace=underlying_embeddings.model_name
)

# 4. Test embedding text (first run computes it, second run loads it instantly from cache)
texts = ["Lionel Messi led Inter Miami to a thrilling victory."]
embeddings = embedded_model.embed_documents(texts)

print("Cache-backed embeddings generated successfully!")
print("Vector length:", len(embeddings[0]))